package api

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"strings"
	"testing"

	"luckydraw/internal/store"
)

type client struct {
	t    *testing.T
	base string
	c    *http.Client
}

func (c client) do(method, path, ctype string, body io.Reader, want int) []byte {
	c.t.Helper()
	req, _ := http.NewRequest(method, c.base+path, body)
	req.Header.Set("Content-Type", ctype)
	res, err := c.c.Do(req)
	if err != nil {
		c.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	if res.StatusCode != want {
		c.t.Fatalf("%s %s: %d want %d: %s", method, path, res.StatusCode, want, b)
	}
	return b
}

func (c client) json(method, path, body string, want int) []byte {
	c.t.Helper()
	return c.do(method, path, "application/json", strings.NewReader(body), want)
}

func (c client) file(path, name string, data []byte, want int) []byte {
	c.t.Helper()
	var buf bytes.Buffer
	m := multipart.NewWriter(&buf)
	w, _ := m.CreateFormFile("file", name)
	w.Write(data)
	m.Close()
	return c.do("POST", path, m.FormDataContentType(), &buf, want)
}

func TestFullFlow(t *testing.T) {
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	ctx, cancel := context.WithCancel(context.Background())
	srv := httptest.NewServer(New(ctx, st, "secret"))
	defer srv.Close()
	defer cancel()
	jar, _ := cookiejar.New(nil)
	c := client{t, srv.URL, &http.Client{Jar: jar}}

	// ทุกเส้นทางของผู้ดูแลต้องปิดก่อนเข้าสู่ระบบ
	for _, p := range []string{"GET /api/employees", "DELETE /api/employees", "POST /api/employees/import", "POST /api/prizes", "DELETE /api/chain/1",
		"GET /api/winners", "PATCH /api/winners/1", "GET /api/winners/export", "GET /api/audit", "PUT /api/settings", "POST /api/reset"} {
		m, path, _ := strings.Cut(p, " ")
		c.json(m, path, "{}", 401)
	}
	c.json("POST", "/api/auth/login", `{"password":"wrong"}`, 401)
	c.json("POST", "/api/auth/login", `{"password":"secret"}`, 200)

	c.file("/api/employees/import", "a.csv", []byte("รหัส,ชื่อ\n1,ก\n2,ข\n3,ค\n"), 200)
	c.json("POST", "/api/prizes", `{"name":"ทอง","quantity":2,"batch":2}`, 200)
	c.file("/api/prizes/1/image", "x.png", []byte("<svg onload=alert(1)>"), 400)
	c.file("/api/prizes/1/image", "x.png", []byte("\x89PNG\r\n\x1a\nxxxx"), 200)

	res, err := http.Get(srv.URL + "/api/events")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	sc := bufio.NewScanner(res.Body)
	next := func() (s store.Snapshot) {
		for sc.Scan() {
			if d, ok := strings.CutPrefix(sc.Text(), "data: "); ok {
				if err := json.Unmarshal([]byte(d), &s); err != nil {
					t.Fatal(err)
				}
				return
			}
		}
		t.Fatal("stream ended")
		return
	}
	next()
	for _, step := range []struct{ path, body, phase string }{
		{"select", `{"prizeId":1}`, "ready"}, {"start", `{"count":2}`, "rolling"}, {"stop", "", "revealed"},
	} {
		c.json("POST", "/api/draw/"+step.path, step.body, 200)
		s := next()
		if s.Phase != step.phase {
			t.Fatalf("%s: phase %s", step.path, s.Phase)
		}
		if step.phase == "rolling" && len(s.Winners) != 0 {
			t.Fatal("winners leaked before reveal")
		}
		if step.phase == "revealed" && len(s.Winners) != 2 {
			t.Fatal("want 2 winners")
		}
	}
	c.json("POST", "/api/draw/stop", "", 409)

	// รางวัลธรรมดาเล่นได้โดยไม่ต้องเข้าสู่ระบบ แต่ยกเลิกผลไม่ได้
	guest := client{t, srv.URL, &http.Client{}}
	if b := guest.json("GET", "/api/people?q=1", "", 200); !strings.Contains(string(b), `"code":"1"`) {
		t.Fatalf("search: %s", b)
	}
	guest.json("POST", "/api/chain", `{"drawerId":1,"after":0}`, 200)
	guest.json("POST", "/api/chain", `{"drawerId":1,"after":0}`, 409)
	guest.json("GET", "/api/prizes", "", 200)
	guest.json("DELETE", "/api/chain/1", "", 401)
	c.json("DELETE", "/api/chain/1", "", 200)
	c.json("PATCH", "/api/winners/1", `{"status":"received"}`, 200)
	c.json("PATCH", "/api/winners/1", `{"status":"x"}`, 409)
	guest.json("POST", "/api/draw/skip", `{"winnerId":1}`, 409) // รับรางวัลแล้ว
	guest.json("POST", "/api/draw/skip", `{"winnerId":2}`, 200)
	guest.json("PATCH", "/api/winners/2", `{"status":"cancelled"}`, 401)
	if b := c.json("GET", "/api/winners/export", "", 200); !bytes.HasPrefix(b, []byte("PK")) {
		t.Fatal("not xlsx")
	}
	c.json("GET", "/api/uploads/..%5Cluckydraw.db", "", 404)
	c.json("GET", "/api/uploads/..%2Fluckydraw.db", "", 404)
	c.json("POST", "/api/reset", `{"confirm":"no"}`, 409)
	c.json("POST", "/api/reset", `{"confirm":"RESET"}`, 200)
	c.json("POST", "/api/auth/logout", "", 200)
	c.json("GET", "/api/auth/me", "", 401)
}
