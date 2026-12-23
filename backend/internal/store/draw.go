package store

import (
	"crypto/rand"
	"encoding/json"
	"math/big"
	"slices"
	"strings"
)

// MaxBatch คือจำนวนผู้โชคดีสูงสุดต่อการจับหนึ่งครั้ง (เท่าที่จอเวทีแสดงได้ชัด)
const MaxBatch = 50

const (
	PhaseIdle     = "idle"     // หน้าจอต้อนรับ
	PhaseReady    = "ready"    // แสดงรางวัลที่จะจับ
	PhaseRolling  = "rolling"  // รายชื่อกำลังวิ่ง
	PhaseRevealed = "revealed" // ประกาศผล
)

// stage ถูกเก็บลงฐานข้อมูล ถ้าเครื่องดับกลางงาน เปิดใหม่จะกลับมาที่จอเดิม
type stage struct {
	Phase     string  `json:"phase"`
	PrizeID   int64   `json:"prizeId"`
	Count     int     `json:"count"`
	WinnerIDs []int64 `json:"winnerIds"`
}

type Winner struct {
	ID         int64  `json:"id"`
	PrizeID    int64  `json:"prizeId"`
	Prize      string `json:"prize"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	Department string `json:"department"`
	Position   string `json:"position"`
	Status     string `json:"status"`
	DrawnAt    string `json:"drawnAt"`
}

type Snapshot struct {
	Settings Settings `json:"settings"`
	Phase    string   `json:"phase"`
	Prize    *Prize   `json:"prize"`
	Count    int      `json:"count"`
	Winners  []Winner `json:"winners"`
	Eligible int      `json:"eligible"`
	Total    int      `json:"total"`
	Prizes   int      `json:"prizes"`
	Drawn    int      `json:"drawn"`
	Rev      int      `json:"rev"` // เพิ่มทุกครั้งที่ข้อมูลใดๆ เปลี่ยน
}

func getKV(q querier, key string, dst any) error {
	var v string
	err := q.QueryRow(`SELECT value FROM kv WHERE key=?`, key).Scan(&v)
	if missing(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal([]byte(v), dst)
}

func setKV(t *txn, key string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	_, err = t.Exec(`INSERT INTO kv VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`, key, string(b))
	return err
}

func readStage(q querier) (stage, error) {
	st := stage{Phase: PhaseIdle}
	err := getKV(q, "stage", &st)
	return st, err
}

func writeStage(t *txn, st stage) error { return setKV(t, "stage", st) }

const eligibleFrom = ` FROM employees e WHERE e.active
	AND NOT EXISTS (SELECT 1 FROM winners w WHERE w.employee_id=e.id AND w.status<>'cancelled')`

const winnerSelect = `SELECT w.id,w.prize_id,p.name,e.code,e.name,e.department,e.position,w.status,w.drawn_at
	FROM winners w JOIN prizes p ON p.id=w.prize_id JOIN employees e ON e.id=w.employee_id`

func queryWinners(q querier, where string, args ...any) ([]Winner, error) {
	rows, err := q.Query(winnerSelect+" "+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Winner{}
	for rows.Next() {
		var w Winner
		if err := rows.Scan(&w.ID, &w.PrizeID, &w.Prize, &w.Code, &w.Name, &w.Department, &w.Position, &w.Status, &w.DrawnAt); err != nil {
			return nil, err
		}
		out = append(out, w)
	}
	return out, rows.Err()
}

func (s *Store) Winners() ([]Winner, error) {
	return queryWinners(s.db, `ORDER BY p.sort_order,p.id,w.id`)
}

// PublicWinners คือรายชื่อที่ยังมีผล สำหรับหน้าประกาศ
func (s *Store) PublicWinners() ([]Winner, error) {
	return queryWinners(s.db, `WHERE w.status IN ('won','received') ORDER BY p.sort_order,p.id,w.id`)
}

func (s *Store) Snapshot() (snap Snapshot, err error) {
	err = s.read(func(t *txn) error {
		snap, err = snapshot(t)
		return err
	})
	return
}

func snapshot(t *txn) (Snapshot, error) {
	snap := Snapshot{Winners: []Winner{}}
	var err error
	if snap.Settings, err = readSettings(t); err != nil {
		return snap, err
	}
	if err = getKV(t, "rev", &snap.Rev); err != nil {
		return snap, err
	}
	st, err := readStage(t)
	if err != nil {
		return snap, err
	}
	snap.Phase, snap.Count = st.Phase, st.Count
	if st.PrizeID != 0 {
		p, err := getPrize(t, st.PrizeID)
		if err != nil {
			return snap, err
		}
		snap.Prize = &p
	}
	if len(st.WinnerIDs) > 0 {
		args := make([]any, len(st.WinnerIDs))
		for i, id := range st.WinnerIDs {
			args[i] = id
		}
		marks := strings.TrimSuffix(strings.Repeat("?,", len(args)), ",")
		if snap.Winners, err = queryWinners(t, `WHERE w.id IN (`+marks+`) ORDER BY w.id`, args...); err != nil {
			return snap, err
		}
	}
	err = t.QueryRow(`SELECT (SELECT COUNT(*)`+eligibleFrom+`), (SELECT COUNT(*) FROM employees),
		(SELECT COALESCE(SUM(quantity),0) FROM prizes),
		(SELECT COUNT(*) FROM winners WHERE status IN ('won','received'))`).
		Scan(&snap.Eligible, &snap.Total, &snap.Prizes, &snap.Drawn)
	return snap, err
}

type NameTag struct {
	Name       string `json:"name"`
	Department string `json:"department"`
}

// RollingNames คือชื่อสำหรับให้วิ่งบนจอเท่านั้น ไม่มีผลต่อการสุ่ม
func (s *Store) RollingNames() ([]NameTag, error) {
	return s.nameTags(`SELECT e.name,e.department` + eligibleFrom + ` ORDER BY RANDOM() LIMIT 200`)
}

func (s *Store) nameTags(query string) ([]NameTag, error) {
	rows, err := s.db.Query(query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []NameTag{}
	for rows.Next() {
		var n NameTag
		if err := rows.Scan(&n.Name, &n.Department); err != nil {
			return nil, err
		}
		out = append(out, n)
	}
	return out, rows.Err()
}

// SelectPrize เปลี่ยนรางวัลบนจอเวที (0 = กลับหน้าต้อนรับ)
func (s *Store) SelectPrize(id int64) error {
	return s.tx(func(t *txn) error {
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.Phase == PhaseRolling {
			return conflict("กำลังสุ่มอยู่ กรุณาหยุดก่อนเปลี่ยนรางวัล")
		}
		if id == 0 {
			return writeStage(t, stage{Phase: PhaseIdle})
		}
		if _, err := getPrize(t, id); err != nil {
			return err
		}
		return writeStage(t, stage{Phase: PhaseReady, PrizeID: id})
	})
}

func checkCapacity(t *txn, prizeID int64, count int) (Prize, error) {
	p, err := getPrize(t, prizeID)
	if err != nil {
		return p, err
	}
	if left := p.Quantity - p.Drawn; count > left {
		return p, conflict("รางวัลนี้เหลือ %d รางวัล จับ %d ไม่ได้", left, count)
	}
	var pool int
	if err := t.QueryRow(`SELECT COUNT(*)` + eligibleFrom).Scan(&pool); err != nil {
		return p, err
	}
	if count > pool {
		return p, conflict("มีผู้มีสิทธิ์เหลือ %d คน จับ %d ไม่ได้", pool, count)
	}
	return p, nil
}

func (s *Store) StartDraw(count int) error {
	if count < 1 || count > MaxBatch {
		return conflict("จำนวนที่จับต่อครั้งต้องอยู่ระหว่าง 1-%d", MaxBatch)
	}
	return s.tx(func(t *txn) error {
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.PrizeID == 0 {
			return conflict("กรุณาเลือกรางวัลก่อน")
		}
		if st.Phase == PhaseRolling {
			return conflict("กำลังสุ่มอยู่แล้ว")
		}
		if _, err := checkCapacity(t, st.PrizeID, count); err != nil {
			return err
		}
		return writeStage(t, stage{Phase: PhaseRolling, PrizeID: st.PrizeID, Count: count})
	})
}

// CancelDraw หยุดโดยไม่จับผู้โชคดี
func (s *Store) CancelDraw() error {
	return s.tx(func(t *txn) error {
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.Phase != PhaseRolling {
			return conflict("ไม่ได้อยู่ระหว่างการสุ่ม")
		}
		return writeStage(t, stage{Phase: PhaseReady, PrizeID: st.PrizeID})
	})
}

// StopDraw สุ่มผู้โชคดีและบันทึกผลใน transaction เดียว
// ผลจึงออกครบทุกคนหรือไม่ออกเลย และกดซ้ำไม่ทำให้จับเกิน
func (s *Store) StopDraw() error {
	return s.tx(func(t *txn) error {
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.Phase != PhaseRolling {
			return conflict("ไม่ได้อยู่ระหว่างการสุ่ม")
		}
		prize, err := checkCapacity(t, st.PrizeID, st.Count)
		if err != nil {
			return err
		}
		ids, err := queryIDs(t, `SELECT e.id`+eligibleFrom+` ORDER BY e.id`)
		if err != nil {
			return err
		}
		if err := pick(ids, st.Count); err != nil {
			return err
		}
		next := stage{Phase: PhaseRevealed, PrizeID: st.PrizeID, Count: st.Count}
		at := now()
		for _, id := range ids[:st.Count] {
			var wid int64
			if err := t.QueryRow(`INSERT INTO winners(prize_id,employee_id,drawn_at) VALUES(?,?,?) RETURNING id`, st.PrizeID, id, at).Scan(&wid); err != nil {
				return err
			}
			next.WinnerIDs = append(next.WinnerIDs, wid)
			var code, name string
			if err := t.QueryRow(`SELECT code,name FROM employees WHERE id=?`, id).Scan(&code, &name); err != nil {
				return err
			}
			if err := logAudit(t, "draw", "%s → %s %s (จากผู้มีสิทธิ์ %d คน)", prize.Name, code, name, len(ids)); err != nil {
				return err
			}
		}
		return writeStage(t, next)
	})
}

func queryIDs(q querier, query string, args ...any) ([]int64, error) {
	rows, err := q.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

// pick สลับ n ตัวแรกของ ids แบบ Fisher-Yates ด้วย crypto/rand
// ทุกคนมีโอกาสเท่ากัน และ rand.Int ไม่มี modulo bias
func pick(ids []int64, n int) error {
	for i := 0; i < n; i++ {
		r, err := rand.Int(rand.Reader, big.NewInt(int64(len(ids)-i)))
		if err != nil {
			return err
		}
		j := i + int(r.Int64())
		ids[i], ids[j] = ids[j], ids[i]
	}
	return nil
}

var statusLabel = map[string]string{
	"won": "รอรับรางวัล", "received": "รับรางวัลแล้ว", "forfeited": "สละสิทธิ์", "cancelled": "ยกเลิก (คืนสิทธิ์)",
}

func StatusLabel(s string) string { return statusLabel[s] }

// SetWinnerStatus: forfeited = คืนรางวัลเข้ากองแต่ไม่ให้คนเดิมลุ้นอีก, cancelled = ยกเลิกผลและคืนสิทธิ์ให้ลุ้นใหม่
func (s *Store) SetWinnerStatus(id int64, status string) error {
	if statusLabel[status] == "" {
		return conflict("สถานะไม่ถูกต้อง")
	}
	return s.tx(func(t *txn) error { return setStatus(t, id, status) })
}

// SkipWinner ข้ามผู้โชคดีที่ไม่อยู่ในงาน ใช้จากหน้าเล่นได้โดยไม่ต้องเข้าสู่ระบบ
// จึงจำกัดเฉพาะคนที่กำลังประกาศอยู่บนจอและยังไม่ได้รับรางวัล
func (s *Store) SkipWinner(id int64) error {
	return s.tx(func(t *txn) error {
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.Phase != PhaseRevealed || !slices.Contains(st.WinnerIDs, id) {
			return conflict("ข้ามได้เฉพาะรายชื่อที่กำลังประกาศบนจอ")
		}
		var status string
		if err := t.QueryRow(`SELECT status FROM winners WHERE id=?`, id).Scan(&status); err != nil {
			return err
		}
		if status != "won" {
			return conflict("รายชื่อนี้รับรางวัลหรือถูกข้ามไปแล้ว")
		}
		return setStatus(t, id, "forfeited")
	})
}

func setStatus(t *txn, id int64, status string) error {
	list, err := queryWinners(t, `WHERE w.id=?`, id)
	if err != nil {
		return err
	}
	if len(list) == 0 {
		return notFound("ไม่พบผลรางวัล")
	}
	w := list[0]
	if w.Status == status {
		return nil
	}
	if w.Status == "cancelled" {
		return conflict("ผลนี้ถูกยกเลิกแล้ว แก้ไขไม่ได้")
	}
	if w.Status == "forfeited" && status != "cancelled" {
		p, err := getPrize(t, w.PrizeID)
		if err != nil {
			return err
		}
		if p.Drawn >= p.Quantity {
			return conflict("รางวัลนี้ถูกจับแทนครบแล้ว คืนผลให้คนเดิมไม่ได้")
		}
	}
	if _, err := t.Exec(`UPDATE winners SET status=? WHERE id=?`, status, id); err != nil {
		return err
	}
	return logAudit(t, "winner.status", "%s %s [%s]: %s → %s", w.Code, w.Name, w.Prize, statusLabel[w.Status], statusLabel[status])
}
