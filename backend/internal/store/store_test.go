package store

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
)

func setup(t *testing.T, people, quantity int) (*Store, int64) {
	t.Helper()
	s := open(t)
	var list []Employee
	for i := range people {
		list = append(list, Employee{Code: fmt.Sprintf("%04d", i), Name: fmt.Sprintf("คน %d", i)})
	}
	if _, _, err := s.ImportEmployees(list); err != nil {
		t.Fatal(err)
	}
	must(t, s.SavePrize(Prize{Name: "ทีวี", Quantity: quantity, Batch: 1}))
	ps, err := s.Prizes()
	must(t, err)
	must(t, s.SelectPrize(ps[0].ID))
	return s, ps[0].ID
}

// open ใช้ Postgres เมื่อตั้ง TEST_DATABASE_URL โดยแยก schema ต่อเทสต์
func open(t *testing.T) *Store {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		s, err := Open(t.TempDir())
		must(t, err)
		t.Cleanup(func() { s.Close() })
		return s
	}
	name := "t" + strings.ToLower(rand.Text())
	admin, err := sql.Open("pgx", url)
	must(t, err)
	_, err = admin.Exec("CREATE SCHEMA " + name)
	must(t, err)
	s, err := OpenPostgres(url + "&search_path=" + name)
	must(t, err)
	t.Cleanup(func() {
		s.Close()
		admin.Exec("DROP SCHEMA " + name + " CASCADE")
		admin.Close()
	})
	return s
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func refused(t *testing.T, err error) {
	t.Helper()
	var ue *UserError
	if !errors.As(err, &ue) {
		t.Fatalf("want UserError, got %v", err)
	}
}

func draw(t *testing.T, s *Store, n int) []Winner {
	t.Helper()
	must(t, s.StartDraw(n))
	must(t, s.StopDraw())
	snap, err := s.Snapshot()
	must(t, err)
	if snap.Phase != PhaseRevealed || len(snap.Winners) != n {
		t.Fatalf("phase %s winners %d", snap.Phase, len(snap.Winners))
	}
	return snap.Winners
}

func TestEveryoneWinsAtMostOnce(t *testing.T) {
	s, _ := setup(t, 30, 100)
	seen := map[string]bool{}
	for range 6 {
		for _, w := range draw(t, s, 5) {
			if seen[w.Code] {
				t.Fatalf("%s won twice", w.Code)
			}
			seen[w.Code] = true
		}
	}
	refused(t, s.StartDraw(1)) // ไม่มีผู้มีสิทธิ์เหลือ
}

func TestQuantityIsNeverExceeded(t *testing.T) {
	s, id := setup(t, 30, 3)
	refused(t, s.StartDraw(4))
	draw(t, s, 3)
	refused(t, s.StartDraw(1))
	refused(t, s.SavePrize(Prize{ID: id, Name: "ทีวี", Quantity: 2, Batch: 1}))
	_, err := s.DeletePrize(id)
	refused(t, err)
}

func TestConcurrentStopDrawsOnce(t *testing.T) {
	s, _ := setup(t, 50, 50)
	must(t, s.StartDraw(2))
	var wg sync.WaitGroup
	var mu sync.Mutex
	ok := 0
	for range 20 {
		wg.Go(func() {
			if s.StopDraw() == nil {
				mu.Lock()
				ok++
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	ws, err := s.Winners()
	must(t, err)
	if ok != 1 || len(ws) != 2 {
		t.Fatalf("ok=%d winners=%d", ok, len(ws))
	}
}

func TestForfeitAndCancel(t *testing.T) {
	s, _ := setup(t, 2, 1)
	first := draw(t, s, 1)[0]
	must(t, s.SetWinnerStatus(first.ID, "forfeited"))
	second := draw(t, s, 1)[0] // คืนรางวัลเข้ากอง แต่คนเดิมไม่ได้ลุ้นอีก
	if second.Code == first.Code {
		t.Fatal("forfeited person was drawn again")
	}
	refused(t, s.SetWinnerStatus(first.ID, "won")) // รางวัลถูกจับแทนครบแล้ว
	must(t, s.SetWinnerStatus(first.ID, "cancelled"))
	refused(t, s.SetWinnerStatus(first.ID, "won"))
	must(t, s.SetWinnerStatus(second.ID, "forfeited"))
	if w := draw(t, s, 1)[0]; w.Code != first.Code { // ได้สิทธิ์คืนและเป็นคนเดียวที่เหลือ
		t.Fatalf("got %s", w.Code)
	}
}

func TestSkipAbsentWinner(t *testing.T) {
	s, id := setup(t, 4, 2)
	old := draw(t, s, 1)[0]
	round := draw(t, s, 1)[0]
	refused(t, s.SkipWinner(old.ID)) // ไม่ได้อยู่บนจอแล้ว
	must(t, s.SkipWinner(round.ID))
	refused(t, s.SkipWinner(round.ID)) // กดซ้ำ
	next := draw(t, s, 1)[0]
	if next.Code == round.Code || next.Code == old.Code {
		t.Fatalf("%s drawn again", next.Code)
	}
	must(t, s.SetWinnerStatus(next.ID, "received"))
	refused(t, s.SkipWinner(next.ID))
	must(t, s.SelectPrize(id))
	refused(t, s.SkipWinner(next.ID))
}

func TestInactiveIsExcluded(t *testing.T) {
	s, _ := setup(t, 3, 3)
	es, err := s.Employees()
	must(t, err)
	es[0].Active = false
	must(t, s.SaveEmployee(es[0]))
	refused(t, s.StartDraw(3))
	for _, w := range draw(t, s, 2) {
		if w.Code == es[0].Code {
			t.Fatal("inactive employee won")
		}
	}
}

func TestStageLocksAndCancel(t *testing.T) {
	s, id := setup(t, 3, 3)
	must(t, s.StartDraw(1))
	refused(t, s.StartDraw(1))
	refused(t, s.SelectPrize(id))
	_, err := s.ResetDraws()
	refused(t, err)
	must(t, s.CancelDraw())
	refused(t, s.StopDraw())
	ws, err := s.Winners()
	must(t, err)
	if len(ws) != 0 {
		t.Fatal("cancel must not draw")
	}
}

func TestResetKeepsBackup(t *testing.T) {
	s, _ := setup(t, 5, 5)
	draw(t, s, 3)
	name, err := s.ResetDraws()
	must(t, err)
	snap, err := s.Snapshot()
	must(t, err)
	if snap.Drawn != 0 || snap.Eligible != 5 || snap.Phase != PhaseIdle {
		t.Fatalf("%+v", snap)
	}
	var b int
	if s.db.pg {
		must(t, s.db.QueryRow(`SELECT json_array_length(data::json->'winners') FROM backups WHERE name=?`, name).Scan(&b))
	} else {
		b = openFile(t, s.dir+"/"+name)
	}
	if b != 3 {
		t.Fatalf("backup has %d winners", b)
	}
}

func openFile(t *testing.T, path string) (n int) {
	t.Helper()
	s, err := Open(t.TempDir())
	must(t, err)
	defer s.Close()
	_, err = s.db.Exec(`ATTACH DATABASE ? AS b`, path)
	must(t, err)
	must(t, s.db.QueryRow(`SELECT COUNT(*) FROM b.winners`).Scan(&n))
	_, err = s.db.Exec(`DETACH DATABASE b`)
	must(t, err)
	return
}

// ทุกตำแหน่งต้องมีโอกาสใกล้เคียงกัน (chi-square, df=9, p≈1e-6 ที่ 45)
func TestPickIsUniform(t *testing.T) {
	const n, k, rounds = 10, 3, 60000
	var hits [n]int
	for range rounds {
		ids := []int64{0, 1, 2, 3, 4, 5, 6, 7, 8, 9}
		must(t, pick(ids, k))
		for _, v := range ids[:k] {
			hits[v]++
		}
	}
	want, chi := float64(rounds*k)/n, 0.0
	for _, h := range hits {
		d := float64(h) - want
		chi += d * d / want
	}
	if chi > 45 {
		t.Fatalf("chi-square %.1f, hits %v", chi, hits)
	}
}

func TestTwoServersShareOneDatabase(t *testing.T) {
	a := open(t)
	if !a.db.pg {
		t.Skip("เฉพาะ Postgres")
	}
	b := &Store{db: conn{a.db.DB, true}} // อีก instance ที่ไม่แชร์หน่วยความจำ
	var list []Employee
	for i := range 40 {
		list = append(list, Employee{Code: fmt.Sprint(i), Name: "คน"})
	}
	_, _, err := a.ImportEmployees(list)
	must(t, err)
	before, err := b.Snapshot()
	must(t, err)
	var wg sync.WaitGroup
	for i := range 20 { // กดพร้อมกันจากสองเครื่อง ต้องได้ครั้งเดียว
		wg.Go(func() { _, _ = []*Store{a, b}[i%2].DrawNext(1, 0) })
	}
	wg.Wait()
	c, err := b.Chain()
	must(t, err)
	after, err := b.Snapshot()
	must(t, err)
	if len(c.Links) != 1 || after.Rev != before.Rev+1 {
		t.Fatalf("links %d rev %d -> %d", len(c.Links), before.Rev, after.Rev)
	}
}

func TestImages(t *testing.T) {
	s := open(t)
	must(t, s.PutImage("a.png", []byte{1, 0, 2}))
	b, err := s.Image("a.png")
	must(t, err)
	if len(b) != 3 || b[1] != 0 {
		t.Fatal(b)
	}
	must(t, s.DeleteImage("a.png"))
	_, err = s.Image("a.png")
	refused(t, err)
}
