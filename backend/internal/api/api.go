// Package api ให้บริการ HTTP API และ Server-Sent Events
package api

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"luckydraw/internal/sheet"
	"luckydraw/internal/store"
)

const (
	cookieName = "luckydraw_session"
	playCookie = "luckydraw_play"
	sessionTTL = 24 * time.Hour
	maxUpload  = 4 << 20 // Vercel จำกัดคำขอไว้ที่ 4.5 MB
	xlsxType   = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
)

type server struct {
	st       *store.Store
	hub      *hub
	password [32]byte
	playCode string   // ว่าง = เล่นได้โดยไม่ต้องใส่รหัส
	sessions sync.Map // hash -> เวลาที่ต้องตรวจกับฐานข้อมูลใหม่
	cache    stageCache
	logins   chan struct{} // จำกัดการลองรหัสผ่านพร้อมกัน
	ctx      context.Context
}

// New สร้าง handler; เมื่อ ctx ถูกยกเลิก การเชื่อมต่อ SSE ทั้งหมดจะปิดลง
func New(ctx context.Context, st *store.Store, password, playCode string) http.Handler {
	s := &server{st: st, hub: newHub(), password: sha256.Sum256([]byte(password)), playCode: playCode, logins: make(chan struct{}, 4), ctx: ctx}
	mux := http.NewServeMux()

	play := func(pattern string, h http.HandlerFunc) { mux.HandleFunc(pattern, s.playAuth(h)) }

	// จอเวทีและหน้าประกาศผล
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) { reply(w, map[string]bool{"ok": true}, nil) })
	play("GET /api/stage", s.stage)
	play("GET /api/stage/names", get(st.RollingNames))
	play("GET /api/results", get(st.PublicWinners))
	play("GET /api/events", s.events)

	// หน้าเล่น: ไม่ต้องเข้าสู่ระบบผู้ดูแล แต่ต้องใส่รหัสงานถ้าตั้ง PLAY_CODE ไว้
	type selectReq struct {
		PrizeID int64 `json:"prizeId"`
	}
	type startReq struct {
		Count int `json:"count"`
	}
	type skipReq struct {
		WinnerID int64 `json:"winnerId"`
	}
	type chainReq struct {
		DrawerID int64 `json:"drawerId"`
		After    int64 `json:"after"`
	}
	play("GET /api/people", func(w http.ResponseWriter, r *http.Request) {
		v, err := st.SearchPeople(r.URL.Query().Get("q"))
		reply(w, v, err)
	})
	play("GET /api/chain", get(st.Chain))
	play("GET /api/chain/names", get(st.ChainNames))
	play("POST /api/chain", func(w http.ResponseWriter, r *http.Request) {
		var v chainReq
		if !decode(w, r, &v) {
			return
		}
		link, err := st.DrawNext(v.DrawerID, v.After)
		if err == nil {
			s.changed()
		}
		reply(w, link, err)
	})
	play("GET /api/prizes", get(st.Prizes))
	play("POST /api/draw/select", body(s, func(_ int64, v selectReq) error { return st.SelectPrize(v.PrizeID) }))
	play("POST /api/draw/start", body(s, func(_ int64, v startReq) error { return st.StartDraw(v.Count) }))
	play("POST /api/draw/stop", s.action(st.StopDraw))
	play("POST /api/draw/cancel", s.action(st.CancelDraw))
	play("POST /api/draw/skip", body(s, func(_ int64, v skipReq) error { return st.SkipWinner(v.WinnerID) }))
	mux.HandleFunc("GET /api/uploads/{file}", s.image)
	mux.HandleFunc("POST /api/auth/login", s.login)
	mux.HandleFunc("POST /api/auth/play", s.playLogin)
	play("GET /api/auth/play", func(w http.ResponseWriter, r *http.Request) { reply(w, map[string]bool{"ok": true}, nil) })

	// ผู้ดูแล
	admin := func(pattern string, h http.HandlerFunc) { mux.HandleFunc(pattern, s.auth(h)) }
	admin("GET /api/auth/me", func(w http.ResponseWriter, r *http.Request) { reply(w, map[string]bool{"ok": true}, nil) })
	admin("POST /api/auth/logout", s.logout)

	admin("GET /api/employees", get(st.Employees))
	admin("POST /api/employees", body(s, func(_ int64, e store.Employee) error { e.ID = 0; return st.SaveEmployee(e) }))
	admin("PUT /api/employees/{id}", body(s, func(id int64, e store.Employee) error { e.ID = id; return st.SaveEmployee(e) }))
	admin("DELETE /api/employees/{id}", s.byID(st.DeleteEmployee))
	admin("DELETE /api/employees", s.action(st.ClearEmployees))
	admin("POST /api/employees/import", s.importEmployees)
	admin("GET /api/employees/template", func(w http.ResponseWriter, r *http.Request) {
		b, err := sheet.Template()
		download(w, "employees-template.xlsx", b, err)
	})

	admin("POST /api/prizes", body(s, func(_ int64, p store.Prize) error { p.ID = 0; return st.SavePrize(p) }))
	admin("PUT /api/prizes/{id}", body(s, func(id int64, p store.Prize) error { p.ID = id; return st.SavePrize(p) }))
	admin("DELETE /api/prizes/{id}", s.byID(func(id int64) error {
		img, err := st.DeletePrize(id)
		s.removeImage(img)
		return err
	}))
	admin("POST /api/prizes/{id}/image", s.uploadImage)
	admin("DELETE /api/prizes/{id}/image", s.byID(func(id int64) error {
		old, err := st.SetPrizeImage(id, "")
		s.removeImage(old)
		return err
	}))

	type statusReq struct {
		Status string `json:"status"`
	}

	admin("DELETE /api/chain/{id}", s.byID(st.CancelLink))
	admin("GET /api/winners", get(st.Winners))
	admin("PATCH /api/winners/{id}", body(s, func(id int64, v statusReq) error { return st.SetWinnerStatus(id, v.Status) }))
	admin("GET /api/winners/export", func(w http.ResponseWriter, r *http.Request) {
		list, err := st.Winners()
		if err != nil {
			fail(w, err)
			return
		}
		chain, err := st.Chain()
		if err != nil {
			fail(w, err)
			return
		}
		b, err := sheet.Winners(list, chain.Links)
		download(w, "lucky-draw-winners.xlsx", b, err)
	})
	admin("GET /api/audit", get(st.Audit))
	admin("PUT /api/settings", body(s, func(_ int64, v store.Settings) error { return st.SaveSettings(v) }))
	admin("POST /api/reset", func(w http.ResponseWriter, r *http.Request) {
		var v struct {
			Confirm string `json:"confirm"`
		}
		if !decode(w, r, &v) {
			return
		}
		if v.Confirm != "RESET" {
			fail(w, &store.UserError{Msg: "กรุณาพิมพ์ RESET เพื่อยืนยัน"})
			return
		}
		name, err := st.ResetDraws()
		if err == nil {
			s.changed()
		}
		reply(w, map[string]string{"backup": name}, err)
	})
	return mux
}

// ---- helpers ----

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, err error) {
	var ue *store.UserError
	if errors.As(err, &ue) {
		code := http.StatusConflict
		if ue.NotFound {
			code = http.StatusNotFound
		}
		writeJSON(w, code, map[string]string{"error": ue.Msg})
		return
	}
	log.Printf("internal error: %v", err)
	writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "ระบบขัดข้อง กรุณาดู log ของ backend"})
}

func badRequest(w http.ResponseWriter, msg string) {
	writeJSON(w, http.StatusBadRequest, map[string]string{"error": msg})
}

func reply(w http.ResponseWriter, v any, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	writeJSON(w, http.StatusOK, v)
}

func get[T any](fn func() (T, error)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		v, err := fn()
		reply(w, v, err)
	}
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(v); err != nil {
		badRequest(w, "ข้อมูลที่ส่งมาไม่ถูกต้อง")
		return false
	}
	return true
}

func pathID(w http.ResponseWriter, r *http.Request) (int64, bool) {
	raw := r.PathValue("id")
	if raw == "" {
		return 0, true
	}
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		badRequest(w, "รหัสรายการไม่ถูกต้อง")
		return 0, false
	}
	return id, true
}

// done ตอบกลับและแจ้งทุกจอเมื่อบันทึกสำเร็จ
func (s *server) done(w http.ResponseWriter, err error) {
	if err == nil {
		s.changed()
	}
	reply(w, map[string]bool{"ok": true}, err)
}

func body[T any](s *server, fn func(int64, T) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id, ok := pathID(w, r)
		if !ok {
			return
		}
		var v T
		if decode(w, r, &v) {
			s.done(w, fn(id, v))
		}
	}
}

func (s *server) byID(fn func(int64) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if id, ok := pathID(w, r); ok {
			s.done(w, fn(id))
		}
	}
}

func (s *server) action(fn func() error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) { s.done(w, fn()) }
}

func download(w http.ResponseWriter, name string, b []byte, err error) {
	if err != nil {
		fail(w, err)
		return
	}
	w.Header().Set("Content-Type", xlsxType)
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s"`, name))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(b)
}

func upload(w http.ResponseWriter, r *http.Request) ([]byte, string, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, maxUpload)
	f, h, err := r.FormFile("file")
	if err != nil {
		badRequest(w, "ไม่พบไฟล์ หรือไฟล์ใหญ่เกิน 4 MB")
		return nil, "", false
	}
	defer f.Close()
	b, err := io.ReadAll(f)
	if err != nil {
		badRequest(w, "อ่านไฟล์ไม่สำเร็จ")
		return nil, "", false
	}
	return b, h.Filename, true
}

// ---- auth ----

func hashToken(t string) string {
	h := sha256.Sum256([]byte(t))
	return hex.EncodeToString(h[:])
}

func (s *server) auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c, err := r.Cookie(cookieName)
		if err == nil {
			ok, err := s.st.HasSession(hashToken(c.Value))
			if err != nil {
				fail(w, err)
				return
			}
			if ok {
				next(w, r)
				return
			}
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "กรุณาเข้าสู่ระบบ"})
	}
}

// playAuth ผ่านได้ด้วยรหัสงานหรือ session ของผู้ดูแล จอถามสถานะทุกวินาทีจึงจำผลไว้หนึ่งนาที
func (s *server) playAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if s.playCode == "" {
			next(w, r)
			return
		}
		for name, prefix := range map[string]string{playCookie: "play:", cookieName: ""} {
			c, err := r.Cookie(name)
			if err != nil {
				continue
			}
			hash := prefix + hashToken(c.Value)
			if until, ok := s.sessions.Load(hash); ok && time.Now().Before(until.(time.Time)) {
				next(w, r)
				return
			}
			ok, err := s.st.HasSession(hash)
			if err != nil {
				fail(w, err)
				return
			}
			if ok {
				s.sessions.Store(hash, time.Now().Add(time.Minute))
				next(w, r)
				return
			}
			s.sessions.Delete(hash)
		}
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "กรุณาใส่รหัสงาน"})
	}
}

func setCookie(w http.ResponseWriter, r *http.Request, name, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: maxAge, HttpOnly: true, SameSite: http.SameSiteStrictMode,
		Secure: r.Header.Get("X-Forwarded-Proto") == "https"})
}

func (s *server) login(w http.ResponseWriter, r *http.Request) {
	s.enter(w, r, s.password, cookieName, "", "รหัสผ่านไม่ถูกต้อง")
}

func (s *server) playLogin(w http.ResponseWriter, r *http.Request) {
	s.enter(w, r, sha256.Sum256([]byte(s.playCode)), playCookie, "play:", "รหัสงานไม่ถูกต้อง")
}

func (s *server) enter(w http.ResponseWriter, r *http.Request, want [32]byte, cookie, prefix, wrong string) {
	var v struct {
		Password string `json:"password"`
	}
	if !decode(w, r, &v) {
		return
	}
	got := sha256.Sum256([]byte(v.Password))
	if subtle.ConstantTimeCompare(got[:], want[:]) != 1 {
		// หน่วงเวลาเฉพาะรหัสที่ผิด คนที่รู้รหัสจึงไม่ถูกล็อกแม้มีคนลองเดา
		select {
		case s.logins <- struct{}{}:
			time.Sleep(time.Second)
			<-s.logins
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": wrong})
		default:
			writeJSON(w, http.StatusTooManyRequests, map[string]string{"error": "มีการลองเข้าสู่ระบบมากเกินไป กรุณารอสักครู่"})
		}
		return
	}
	token := rand.Text()
	if err := s.st.AddSession(prefix+hashToken(token), time.Now().Add(sessionTTL)); err != nil {
		fail(w, err)
		return
	}
	setCookie(w, r, cookie, token, int(sessionTTL.Seconds()))
	reply(w, map[string]bool{"ok": true}, nil)
}

func (s *server) logout(w http.ResponseWriter, r *http.Request) {
	c, _ := r.Cookie(cookieName) // ผ่าน auth มาแล้ว จึงมี cookie แน่นอน
	err := s.st.DeleteSession(hashToken(c.Value))
	s.sessions.Delete(hashToken(c.Value))
	setCookie(w, r, cookieName, "", -1)
	reply(w, map[string]bool{"ok": true}, err)
}

// ---- files ----

func (s *server) importEmployees(w http.ResponseWriter, r *http.Request) {
	b, name, ok := upload(w, r)
	if !ok {
		return
	}
	list, warns, err := sheet.ParseEmployees(name, b)
	if err != nil {
		badRequest(w, err.Error())
		return
	}
	added, updated, err := s.st.ImportEmployees(list)
	if err == nil {
		s.changed()
	}
	reply(w, map[string]any{"added": added, "updated": updated, "warnings": warns}, err)
}

func (s *server) uploadImage(w http.ResponseWriter, r *http.Request) {
	id, ok := pathID(w, r)
	if !ok {
		return
	}
	b, _, ok := upload(w, r)
	if !ok {
		return
	}
	ext := map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}[http.DetectContentType(b)]
	if ext == "" {
		badRequest(w, "รองรับเฉพาะรูป PNG, JPG และ WebP")
		return
	}
	file := rand.Text() + ext
	if err := s.st.PutImage(file, b); err != nil {
		fail(w, err)
		return
	}
	old, err := s.st.SetPrizeImage(id, file)
	if err != nil {
		s.removeImage(file)
	} else {
		s.removeImage(old)
	}
	s.done(w, err)
}

func (s *server) removeImage(file string) {
	if file == "" {
		return
	}
	if err := s.st.DeleteImage(file); err != nil {
		log.Printf("remove image: %v", err)
	}
}

func (s *server) image(w http.ResponseWriter, r *http.Request) {
	b, err := s.st.Image(r.PathValue("file"))
	if err != nil {
		fail(w, err)
		return
	}
	w.Header().Set("Content-Type", http.DetectContentType(b))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	_, _ = w.Write(b)
}

// ---- realtime ----

// stageCache รวมคำขอที่มาพร้อมกันจากหลายจอให้อ่านฐานข้อมูลครั้งเดียว
type stageCache struct {
	mu   sync.Mutex
	at   time.Time
	snap store.Snapshot
}

func (s *server) changed() {
	s.cache.mu.Lock()
	s.cache.at = time.Time{}
	s.cache.mu.Unlock()
	s.hub.notify()
}

// stage ใช้เมื่อรันบนคลาวด์ ซึ่งแต่ละจอถามสถานะเป็นระยะแทนการเปิดสายค้าง
func (s *server) stage(w http.ResponseWriter, r *http.Request) {
	s.cache.mu.Lock()
	defer s.cache.mu.Unlock()
	if time.Since(s.cache.at) > 400*time.Millisecond {
		snap, err := s.st.Snapshot()
		if err != nil {
			fail(w, err)
			return
		}
		s.cache.snap, s.cache.at = snap, time.Now()
	}
	reply(w, s.cache.snap, nil)
}

func (s *server) events(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform") // no-transform กัน proxy บีบอัดแล้วหน่วงข้อมูล
	ch, off := s.hub.subscribe()
	defer off()
	rc := http.NewResponseController(w)
	beat := time.NewTicker(10 * time.Second)
	defer beat.Stop()
	for {
		// ส่ง snapshot ทุกรอบ รวม heartbeat ด้วย จอที่พลาดสัญญาณจึงแก้ตัวเองได้
		snap, err := s.st.Snapshot()
		if err != nil {
			log.Printf("snapshot: %v", err)
			return
		}
		b, err := json.Marshal(snap)
		if err != nil {
			return
		}
		if _, err := fmt.Fprintf(w, "data: %s\n\n", b); err != nil {
			return
		}
		if err := rc.Flush(); err != nil {
			return
		}
		select {
		case <-ch:
		case <-beat.C:
		case <-r.Context().Done():
			return
		case <-s.ctx.Done():
			return
		}
	}
}
