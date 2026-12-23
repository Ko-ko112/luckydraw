// Package store เก็บข้อมูลทั้งหมดลง SQLite และเป็นเจ้าของกติกาการจับรางวัล
package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"time"
)

// UserError คือข้อผิดพลาดที่แสดงให้ผู้ใช้เห็นได้โดยตรง
type UserError struct {
	NotFound bool
	Msg      string
}

func (e *UserError) Error() string { return e.Msg }

func conflict(format string, a ...any) error { return &UserError{Msg: fmt.Sprintf(format, a...)} }
func notFound(msg string) error              { return &UserError{NotFound: true, Msg: msg} }

type Store struct {
	db  conn
	dir string // เฉพาะ SQLite
}

const schema = `
CREATE TABLE IF NOT EXISTS employees (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT '',
  position   TEXT NOT NULL DEFAULT '',
  active     INTEGER NOT NULL DEFAULT TRUE
);
CREATE TABLE IF NOT EXISTS prizes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sponsor     TEXT NOT NULL DEFAULT '',
  image       TEXT NOT NULL DEFAULT '',
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  batch       INTEGER NOT NULL DEFAULT 1 CHECK (batch > 0),
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS winners (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  prize_id    INTEGER NOT NULL REFERENCES prizes(id) ON DELETE RESTRICT,
  employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  status      TEXT NOT NULL DEFAULT 'won' CHECK (status IN ('won','received','forfeited','cancelled')),
  drawn_at    TEXT NOT NULL
);
-- ด่านสุดท้ายที่ระดับฐานข้อมูล: หนึ่งคนมีสิทธิ์ได้ครั้งเดียว
CREATE UNIQUE INDEX IF NOT EXISTS winners_once ON winners(employee_id) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS winners_prize ON winners(prize_id);
-- รางวัลธรรมดา: ผู้จับจับชื่อคนต่อไปเป็นทอดๆ แต่ละคนถูกจับได้ครั้งเดียว
CREATE TABLE IF NOT EXISTS chain (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  drawer_id   INTEGER NOT NULL REFERENCES employees(id) ON DELETE RESTRICT,
  employee_id INTEGER NOT NULL UNIQUE REFERENCES employees(id) ON DELETE RESTRICT,
  drawn_at    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT NOT NULL
);`

func (s *Store) Close() error { return s.db.Close() }

// เซิร์ฟเวอร์คลาวด์ใช้เวลา UTC จึงกำหนดเวลาไทยเอง
var thai = time.FixedZone("ICT", 7*3600)

func now() string { return time.Now().In(thai).Format(time.RFC3339) }
func logAudit(t *txn, action, format string, a ...any) error {
	_, err := t.Exec(`INSERT INTO audit(at,action,detail) VALUES(?,?,?)`, now(), action, fmt.Sprintf(format, a...))
	return err
}

type AuditEntry struct {
	ID     int64  `json:"id"`
	At     string `json:"at"`
	Action string `json:"action"`
	Detail string `json:"detail"`
}

func (s *Store) Audit() ([]AuditEntry, error) {
	rows, err := s.db.Query(`SELECT id,at,action,detail FROM audit ORDER BY id DESC LIMIT 500`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []AuditEntry{}
	for rows.Next() {
		var e AuditEntry
		if err := rows.Scan(&e.ID, &e.At, &e.Action, &e.Detail); err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// ---- sessions ----

func (s *Store) AddSession(hash string, expires time.Time) error {
	if _, err := s.db.Exec(`DELETE FROM sessions WHERE expires_at < ?`, time.Now().Unix()); err != nil {
		return err
	}
	_, err := s.db.Exec(`INSERT INTO sessions VALUES(?,?)`, hash, expires.Unix())
	return err
}

func (s *Store) HasSession(hash string) (bool, error) {
	var n int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE token_hash=? AND expires_at>=?`, hash, time.Now().Unix()).Scan(&n)
	return n > 0, err
}

func (s *Store) DeleteSession(hash string) error {
	_, err := s.db.Exec(`DELETE FROM sessions WHERE token_hash=?`, hash)
	return err
}

// ---- backup / reset ----

func (s *Store) backup() (string, error) {
	name := fmt.Sprintf("backup-%s.db", time.Now().In(thai).Format("20060102-150405.000"))
	if !s.db.pg {
		_, err := s.db.Exec(`VACUUM INTO ?`, filepath.Join(s.dir, name))
		return name, err
	}
	// บนคลาวด์ไม่มีไฟล์ให้คัดลอก จึงเก็บผลทั้งหมดเป็น JSON ในตาราง backups
	name = strings.TrimSuffix(name, ".db")
	winners, err := s.Winners()
	if err != nil {
		return "", err
	}
	chain, err := s.Chain()
	if err != nil {
		return "", err
	}
	b, err := json.Marshal(map[string]any{"winners": winners, "chain": chain.Links})
	if err != nil {
		return "", err
	}
	_, err = s.db.Exec(`INSERT INTO backups(name,data) VALUES(?,?)`, name, string(b))
	return name, err
}

// ResetDraws ล้างผลรางวัลทั้งหมด โดยสำรองฐานข้อมูลไว้ก่อนเสมอ
func (s *Store) ResetDraws() (string, error) {
	name, err := s.backup()
	if err != nil {
		return "", fmt.Errorf("สำรองข้อมูลไม่สำเร็จ: %w", err)
	}
	return name, s.tx(func(t *txn) error {
		st, err := readStage(t)
		if err != nil {
			return err
		}
		if st.Phase == PhaseRolling {
			return conflict("กำลังสุ่มรางวัลอยู่ กรุณาหยุดก่อน")
		}
		if _, err := t.Exec(`DELETE FROM winners`); err != nil {
			return err
		}
		if _, err := t.Exec(`DELETE FROM chain`); err != nil {
			return err
		}
		if err := writeStage(t, stage{Phase: PhaseIdle}); err != nil {
			return err
		}
		return logAudit(t, "reset", "ล้างผลรางวัลทั้งหมด (สำรองไว้ที่ %s)", name)
	})
}

// ---- settings ----

type Settings struct {
	Title    string `json:"title"`
	Subtitle string `json:"subtitle"`
}

var defaultSettings = Settings{Title: "งานเลี้ยงปีใหม่ ฝลส.", Subtitle: "ประจำปี 2570"}

type querier interface {
	QueryRow(string, ...any) *sql.Row
	Query(string, ...any) (*sql.Rows, error)
}

func readSettings(q querier) (Settings, error) {
	out := defaultSettings
	err := getKV(q, "settings", &out)
	return out, err
}

func (s *Store) SaveSettings(v Settings) error {
	v.Title, v.Subtitle = strings.TrimSpace(v.Title), strings.TrimSpace(v.Subtitle)
	if v.Title == "" {
		return conflict("กรุณาระบุชื่องาน")
	}
	return s.tx(func(t *txn) error { return setKV(t, "settings", v) })
}

func missing(err error) bool { return errors.Is(err, sql.ErrNoRows) }
