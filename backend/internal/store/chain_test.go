package store

import "testing"

func TestChainVisitsEveryoneOnce(t *testing.T) {
	for range 20 { // หลายรอบ เพราะผู้เริ่มอาจถูกจับกลางทางหรือเป็นคนสุดท้าย
		s, _ := setup(t, 6, 1)
		people, err := s.SearchPeople("0003")
		must(t, err)
		if len(people) != 1 {
			t.Fatalf("search found %d", len(people))
		}
		drawer, after, seen := people[0].ID, int64(0), map[int64]bool{}
		for range 6 {
			l, err := s.DrawNext(drawer, after)
			if err != nil {
				// ทางเดียวที่จบก่อน 6 ครั้ง คือไม่มีใครเหลือ
				t.Fatal(err)
			}
			if l.Drawer.ID != drawer || l.Winner.ID == drawer || seen[l.Winner.ID] {
				t.Fatalf("bad link %+v", l)
			}
			seen[l.Winner.ID] = true
			drawer, after = l.Winner.ID, l.ID
		}
		_, err = s.DrawNext(drawer, after)
		refused(t, err)
		c, err := s.Chain()
		must(t, err)
		if len(c.Links) != 6 || c.Remaining != 0 {
			t.Fatalf("%+v", c)
		}
	}
}

func TestChainGuards(t *testing.T) {
	s, _ := setup(t, 4, 4)
	es, err := s.Employees()
	must(t, err)
	l, err := s.DrawNext(es[0].ID, 0)
	must(t, err)
	_, err = s.DrawNext(es[0].ID, 0) // กดซ้ำ
	refused(t, err)
	refused(t, s.DeleteEmployee(l.Winner.ID))
	refused(t, s.DeleteEmployee(l.Drawer.ID))
	refused(t, s.ClearEmployees())
	if len(draw(t, s, 4)) != 4 { // ผู้ได้รางวัลธรรมดายังลุ้นรางวัลพิเศษได้
		t.Fatal("special pool must be independent")
	}
	must(t, s.CancelLink(l.ID))
	c, err := s.Chain()
	must(t, err)
	if len(c.Links) != 0 || c.Remaining != 4 {
		t.Fatalf("%+v", c)
	}
	es[1].Active = false
	must(t, s.SaveEmployee(es[1]))
	_, err = s.DrawNext(es[1].ID, 0)
	refused(t, err)
	if p, err := s.SearchPeople("%"); err != nil || len(p) != 0 {
		t.Fatalf("wildcard leaked: %v %v", p, err)
	}
	_, err = s.DrawNext(es[0].ID, 0)
	must(t, err)
	_, err = s.ResetDraws()
	must(t, err)
	if c, err = s.Chain(); err != nil || len(c.Links) != 0 {
		t.Fatalf("reset: %+v %v", c, err)
	}
}
