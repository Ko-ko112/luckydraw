package store

import (
	"database/sql"
	"strings"
)

// Person คือข้อมูลเท่าที่หน้าเล่นต้องใช้
type Person struct {
	ID         int64  `json:"id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	Department string `json:"department"`
}

// Link คือการจับหนึ่งครั้งของรางวัลธรรมดา: Drawer จับได้ชื่อ Winner แล้ว Winner เป็นผู้จับคนต่อไป
type Link struct {
	ID      int64  `json:"id"`
	Drawer  Person `json:"drawer"`
	Winner  Person `json:"winner"`
	DrawnAt string `json:"drawnAt"`
}

type Chain struct {
	Links     []Link `json:"links"`
	Remaining int    `json:"remaining"`
}

// ผู้ได้รางวัลธรรมดายังลุ้นรางวัลพิเศษได้ และกลับกัน จึงไม่ดูตาราง winners
const chainPool = ` FROM employees e WHERE e.active=1 AND NOT EXISTS (SELECT 1 FROM chain c WHERE c.employee_id=e.id)`

const linkSelect = `SELECT c.id,c.drawn_at,d.id,d.code,d.name,d.department,e.id,e.code,e.name,e.department
	FROM chain c JOIN employees d ON d.id=c.drawer_id JOIN employees e ON e.id=c.employee_id`

func scanLink(r interface{ Scan(...any) error }) (l Link, err error) {
	err = r.Scan(&l.ID, &l.DrawnAt, &l.Drawer.ID, &l.Drawer.Code, &l.Drawer.Name, &l.Drawer.Department,
		&l.Winner.ID, &l.Winner.Code, &l.Winner.Name, &l.Winner.Department)
	return
}

func (s *Store) Chain() (Chain, error) {
	out := Chain{Links: []Link{}}
	err := s.tx(func(t *sql.Tx) error {
		if err := t.QueryRow(`SELECT COUNT(*)` + chainPool).Scan(&out.Remaining); err != nil {
			return err
		}
		rows, err := t.Query(linkSelect + ` ORDER BY c.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			l, err := scanLink(rows)
			if err != nil {
				return err
			}
			out.Links = append(out.Links, l)
		}
		return rows.Err()
	})
	return out, err
}

// ChainNames คือชื่อสำหรับให้วิ่งบนจอเท่านั้น
func (s *Store) ChainNames() ([]NameTag, error) {
	return s.nameTags(`SELECT e.name,e.department` + chainPool + ` ORDER BY RANDOM() LIMIT 200`)
}

// SearchPeople ค้นผู้จับด้วยชื่อหรือรหัส รหัสที่ตรงพอดีขึ้นก่อน
func (s *Store) SearchPeople(q string) ([]Person, error) {
	out := []Person{}
	q = strings.Join(strings.Fields(q), " ")
	if q == "" {
		return out, nil
	}
	like := "%" + strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q) + "%"
	rows, err := s.db.Query(`SELECT id,code,name,department FROM employees
		WHERE active=1 AND (code LIKE ?1 ESCAPE '\' OR name LIKE ?1 ESCAPE '\')
		ORDER BY code<>?2, code LIMIT 20`, like, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var p Person
		if err := rows.Scan(&p.ID, &p.Code, &p.Name, &p.Department); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// DrawNext ให้ drawer จับชื่อคนต่อไป โดยไม่มีทางจับได้ชื่อตัวเอง
// after คือรายการล่าสุดที่หน้าจอผู้เล่นเห็น ถ้าไม่ตรงแปลว่ากดซ้ำหรือมีจออื่นจับไปแล้ว
func (s *Store) DrawNext(drawer, after int64) (link Link, err error) {
	err = s.tx(func(t *sql.Tx) error {
		var last int64
		if err := t.QueryRow(`SELECT COALESCE(MAX(id),0) FROM chain`).Scan(&last); err != nil {
			return err
		}
		if last != after {
			return conflict("มีการจับจากจออื่นไปแล้ว กรุณาดูรายการล่าสุดแล้วจับใหม่")
		}
		var ok int
		if err := t.QueryRow(`SELECT COUNT(*) FROM employees WHERE id=? AND active=1`, drawer).Scan(&ok); err != nil {
			return err
		}
		if ok == 0 {
			return notFound("ไม่พบผู้จับ หรือผู้จับไม่มีสิทธิ์ร่วมลุ้น")
		}
		ids, err := queryIDs(t, `SELECT e.id`+chainPool+` AND e.id<>? ORDER BY e.id`, drawer)
		if err != nil {
			return err
		}
		if len(ids) == 0 {
			var self int
			if err := t.QueryRow(`SELECT COUNT(*)` + chainPool).Scan(&self); err != nil {
				return err
			}
			if self > 0 {
				return conflict("เหลือชื่อผู้จับเพียงคนเดียว จับชื่อตัวเองไม่ได้ กรุณาเปลี่ยนผู้จับ")
			}
			return conflict("จับครบทุกคนแล้ว")
		}
		if err := pick(ids, 1); err != nil {
			return err
		}
		res, err := t.Exec(`INSERT INTO chain(drawer_id,employee_id,drawn_at) VALUES(?,?,?)`, drawer, ids[0], now())
		if err != nil {
			return err
		}
		id, err := res.LastInsertId()
		if err != nil {
			return err
		}
		if link, err = scanLink(t.QueryRow(linkSelect+` WHERE c.id=?`, id)); err != nil {
			return err
		}
		return logAudit(t, "chain.draw", "รางวัลธรรมดา: %s %s จับได้ %s %s (จากผู้มีสิทธิ์ %d คน)",
			link.Drawer.Code, link.Drawer.Name, link.Winner.Code, link.Winner.Name, len(ids))
	})
	return
}

// CancelLink ยกเลิกการจับหนึ่งครั้งและคืนชื่อเข้ากอง
func (s *Store) CancelLink(id int64) error {
	return s.tx(func(t *sql.Tx) error {
		l, err := scanLink(t.QueryRow(linkSelect+` WHERE c.id=?`, id))
		if missing(err) {
			return notFound("ไม่พบรายการนี้")
		}
		if err != nil {
			return err
		}
		if _, err := t.Exec(`DELETE FROM chain WHERE id=?`, id); err != nil {
			return err
		}
		return logAudit(t, "chain.cancel", "รางวัลธรรมดา: ยกเลิก %s จับได้ %s %s และคืนชื่อเข้ากอง", l.Drawer.Name, l.Winner.Code, l.Winner.Name)
	})
}
