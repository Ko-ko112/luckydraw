package store

import (
	"database/sql"
	"strings"
)

type Employee struct {
	ID         int64  `json:"id"`
	Code       string `json:"code"`
	Name       string `json:"name"`
	Department string `json:"department"`
	Position   string `json:"position"`
	Active     bool   `json:"active"`
	// Status คือสถานะรางวัลล่าสุดที่ยังมีผล ("" = ยังไม่ถูกจับ)
	Status string `json:"status"`
}

func (e *Employee) clean() error {
	e.Code, e.Name = strings.TrimSpace(e.Code), strings.Join(strings.Fields(e.Name), " ")
	e.Department, e.Position = strings.TrimSpace(e.Department), strings.TrimSpace(e.Position)
	if e.Code == "" || e.Name == "" {
		return conflict("กรุณาระบุรหัสพนักงานและชื่อ")
	}
	return nil
}

func (s *Store) Employees() ([]Employee, error) {
	rows, err := s.db.Query(`SELECT e.id,e.code,e.name,e.department,e.position,e.active,COALESCE(w.status,'')
		FROM employees e LEFT JOIN winners w ON w.employee_id=e.id AND w.status<>'cancelled' ORDER BY e.code`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Employee{}
	for rows.Next() {
		var e Employee
		if err := rows.Scan(&e.ID, &e.Code, &e.Name, &e.Department, &e.Position, &e.Active, &e.Status); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// SaveEmployee เพิ่มใหม่เมื่อ ID เป็น 0 ไม่เช่นนั้นแก้ไขรายการเดิม
func (s *Store) SaveEmployee(e Employee) error {
	if err := e.clean(); err != nil {
		return err
	}
	return s.tx(func(t *sql.Tx) error {
		var res sql.Result
		var err error
		if e.ID == 0 {
			res, err = t.Exec(`INSERT INTO employees(code,name,department,position,active) VALUES(?,?,?,?,?)`,
				e.Code, e.Name, e.Department, e.Position, e.Active)
		} else {
			res, err = t.Exec(`UPDATE employees SET code=?,name=?,department=?,position=?,active=? WHERE id=?`,
				e.Code, e.Name, e.Department, e.Position, e.Active, e.ID)
		}
		if isUnique(err) {
			return conflict("รหัสพนักงาน %s มีอยู่แล้ว", e.Code)
		}
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return notFound("ไม่พบพนักงาน")
		}
		return logAudit(t, "employee.save", "%s %s (มีสิทธิ์: %t)", e.Code, e.Name, e.Active)
	})
}

func (s *Store) DeleteEmployee(id int64) error {
	return s.tx(func(t *sql.Tx) error {
		var code, name string
		err := t.QueryRow(`SELECT code,name FROM employees WHERE id=?`, id).Scan(&code, &name)
		if missing(err) {
			return notFound("ไม่พบพนักงาน")
		}
		if err != nil {
			return err
		}
		var n int
		if err := t.QueryRow(`SELECT (SELECT COUNT(*) FROM winners WHERE employee_id=?1)+(SELECT COUNT(*) FROM chain WHERE employee_id=?1 OR drawer_id=?1)`, id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("%s มีประวัติการจับรางวัลแล้ว ลบไม่ได้ ให้ปิดสิทธิ์แทน", name)
		}
		if _, err := t.Exec(`DELETE FROM employees WHERE id=?`, id); err != nil {
			return err
		}
		return logAudit(t, "employee.delete", "%s %s", code, name)
	})
}

func (s *Store) ClearEmployees() error {
	return s.tx(func(t *sql.Tx) error {
		var n int
		if err := t.QueryRow(`SELECT (SELECT COUNT(*) FROM winners)+(SELECT COUNT(*) FROM chain)`).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("มีผลรางวัลอยู่แล้ว ต้องล้างผลรางวัลก่อนจึงจะลบรายชื่อทั้งหมดได้")
		}
		res, err := t.Exec(`DELETE FROM employees`)
		if err != nil {
			return err
		}
		c, _ := res.RowsAffected()
		return logAudit(t, "employee.clear", "ลบรายชื่อทั้งหมด %d คน", c)
	})
}

// ImportEmployees เพิ่มหรืออัปเดตตามรหัสพนักงาน โดยไม่เปลี่ยนสิทธิ์ของคนที่มีอยู่เดิม
func (s *Store) ImportEmployees(list []Employee) (added, updated int, err error) {
	err = s.tx(func(t *sql.Tx) error {
		for _, e := range list {
			if err := e.clean(); err != nil {
				return err
			}
			res, err := t.Exec(`UPDATE employees SET name=?,department=?,position=? WHERE code=?`, e.Name, e.Department, e.Position, e.Code)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n > 0 {
				updated++
				continue
			}
			if _, err := t.Exec(`INSERT INTO employees(code,name,department,position) VALUES(?,?,?,?)`, e.Code, e.Name, e.Department, e.Position); err != nil {
				return err
			}
			added++
		}
		return logAudit(t, "employee.import", "เพิ่มใหม่ %d คน อัปเดต %d คน", added, updated)
	})
	return
}

type Prize struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Sponsor     string `json:"sponsor"`
	Image       string `json:"image"`
	Quantity    int    `json:"quantity"`
	Batch       int    `json:"batch"`
	SortOrder   int    `json:"sortOrder"`
	Drawn       int    `json:"drawn"`
}

const prizeCols = `p.id,p.name,p.description,p.sponsor,p.image,p.quantity,p.batch,p.sort_order,
	(SELECT COUNT(*) FROM winners w WHERE w.prize_id=p.id AND w.status IN ('won','received'))`

func scanPrize(r interface{ Scan(...any) error }) (p Prize, err error) {
	err = r.Scan(&p.ID, &p.Name, &p.Description, &p.Sponsor, &p.Image, &p.Quantity, &p.Batch, &p.SortOrder, &p.Drawn)
	return
}

func getPrize(q querier, id int64) (Prize, error) {
	p, err := scanPrize(q.QueryRow(`SELECT `+prizeCols+` FROM prizes p WHERE p.id=?`, id))
	if missing(err) {
		return p, notFound("ไม่พบรางวัล")
	}
	return p, err
}

func (s *Store) Prizes() ([]Prize, error) {
	rows, err := s.db.Query(`SELECT ` + prizeCols + ` FROM prizes p ORDER BY p.sort_order,p.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Prize{}
	for rows.Next() {
		p, err := scanPrize(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

func (s *Store) SavePrize(p Prize) error {
	p.Name = strings.TrimSpace(p.Name)
	switch {
	case p.Name == "":
		return conflict("กรุณาระบุชื่อรางวัล")
	case p.Quantity < 1 || p.Quantity > 10000:
		return conflict("จำนวนรางวัลต้องอยู่ระหว่าง 1-10,000")
	case p.Batch < 1 || p.Batch > MaxBatch:
		return conflict("จำนวนที่จับต่อครั้งต้องอยู่ระหว่าง 1-%d", MaxBatch)
	}
	return s.tx(func(t *sql.Tx) error {
		if p.ID == 0 {
			if _, err := t.Exec(`INSERT INTO prizes(name,description,sponsor,quantity,batch,sort_order) VALUES(?,?,?,?,?,?)`,
				p.Name, p.Description, p.Sponsor, p.Quantity, p.Batch, p.SortOrder); err != nil {
				return err
			}
		} else {
			old, err := getPrize(t, p.ID)
			if err != nil {
				return err
			}
			if p.Quantity < old.Drawn {
				return conflict("จับรางวัลนี้ไปแล้ว %d รางวัล ลดจำนวนต่ำกว่านี้ไม่ได้", old.Drawn)
			}
			if _, err := t.Exec(`UPDATE prizes SET name=?,description=?,sponsor=?,quantity=?,batch=?,sort_order=? WHERE id=?`,
				p.Name, p.Description, p.Sponsor, p.Quantity, p.Batch, p.SortOrder, p.ID); err != nil {
				return err
			}
		}
		return logAudit(t, "prize.save", "%s จำนวน %d", p.Name, p.Quantity)
	})
}

// SetPrizeImage คืนชื่อไฟล์รูปเดิมเพื่อให้ผู้เรียกลบทิ้ง
func (s *Store) SetPrizeImage(id int64, file string) (old string, err error) {
	err = s.tx(func(t *sql.Tx) error {
		p, err := getPrize(t, id)
		if err != nil {
			return err
		}
		old = p.Image
		_, err = t.Exec(`UPDATE prizes SET image=? WHERE id=?`, file, id)
		return err
	})
	return
}

func (s *Store) DeletePrize(id int64) (image string, err error) {
	err = s.tx(func(t *sql.Tx) error {
		p, err := getPrize(t, id)
		if err != nil {
			return err
		}
		var n int
		if err := t.QueryRow(`SELECT COUNT(*) FROM winners WHERE prize_id=?`, id).Scan(&n); err != nil {
			return err
		}
		if n > 0 {
			return conflict("รางวัลนี้มีประวัติการจับแล้ว ลบไม่ได้")
		}
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.PrizeID == id {
			if st.Phase == PhaseRolling {
				return conflict("กำลังสุ่มรางวัลนี้อยู่")
			}
			if err := writeStage(t, stage{Phase: PhaseIdle}); err != nil {
				return err
			}
		}
		if _, err := t.Exec(`DELETE FROM prizes WHERE id=?`, id); err != nil {
			return err
		}
		image = p.Image
		return logAudit(t, "prize.delete", "%s", p.Name)
	})
	return
}
