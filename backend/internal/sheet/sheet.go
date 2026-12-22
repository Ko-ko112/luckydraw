// Package sheet อ่านและเขียนไฟล์ Excel / CSV
package sheet

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/xuri/excelize/v2"
	"golang.org/x/text/encoding/charmap"

	"luckydraw/internal/store"
)

var headers = map[string]string{
	"รหัสพนักงาน": "code", "รหัส": "code", "code": "code", "employeeid": "code", "employeecode": "code", "id": "code",
	"คำนำหน้า": "prefix", "คำนำหน้าชื่อ": "prefix", "prefix": "prefix",
	"ชื่อ": "name", "ชื่อสกุล": "name", "ชื่อนามสกุล": "name", "ชื่อพนักงาน": "name", "name": "name", "fullname": "name", "firstname": "name",
	"สกุล": "last", "นามสกุล": "last", "lastname": "last", "surname": "last",
	"แผนก": "department", "ฝ่าย": "department", "สังกัด": "department", "หน่วยงาน": "department", "กอง": "department", "department": "department",
	"ตำแหน่ง": "position", "position": "position",
}

func normalize(s string) string {
	return strings.NewReplacer(" ", "", "-", "", "_", "", ".", "", "\ufeff", "", "\u00a0", "").Replace(strings.ToLower(strings.TrimSpace(s)))
}

func readRows(filename string, data []byte) ([][]string, error) {
	if strings.HasSuffix(strings.ToLower(filename), ".csv") {
		if !utf8.Valid(data) { // CSV จาก Excel ภาษาไทยรุ่นเก่า
			var err error
			if data, err = charmap.Windows874.NewDecoder().Bytes(data); err != nil {
				return nil, errors.New("อ่านรหัสอักขระของไฟล์ CSV ไม่ได้ กรุณาบันทึกเป็น CSV UTF-8")
			}
		}
		r := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(data, []byte("\ufeff"))))
		r.FieldsPerRecord = -1
		rows, err := r.ReadAll()
		if err != nil {
			return nil, fmt.Errorf("ไฟล์ CSV ไม่ถูกต้อง: %v", err)
		}
		return rows, nil
	}
	f, err := excelize.OpenReader(bytes.NewReader(data), excelize.Options{UnzipSizeLimit: 200 << 20})
	if err != nil {
		return nil, errors.New("เปิดไฟล์ไม่ได้ รองรับเฉพาะ .xlsx และ .csv")
	}
	defer f.Close()
	return f.GetRows(f.GetSheetName(0))
}

// ParseEmployees คืนรายชื่อที่ถูกต้อง และคำเตือนของแถวที่ถูกข้าม
func ParseEmployees(filename string, data []byte) ([]store.Employee, []string, error) {
	rows, err := readRows(filename, data)
	if err != nil {
		return nil, nil, err
	}
	// หัวตารางอาจไม่ใช่แถวแรก (มีชื่อเอกสารอยู่ด้านบน) จึงค้นใน 10 แถวแรก
	head, cols := -1, map[string]int{}
	for i := 0; i < len(rows) && i < 10 && head < 0; i++ {
		cols = map[string]int{}
		for c, cell := range rows[i] {
			if k, ok := headers[normalize(cell)]; ok {
				if _, dup := cols[k]; !dup {
					cols[k] = c
				}
			}
		}
		_, hasCode := cols["code"]
		_, hasName := cols["name"]
		if hasCode && hasName {
			head = i
		}
	}
	if head < 0 {
		return nil, nil, errors.New("ไม่พบหัวตาราง ต้องมีคอลัมน์ รหัสพนักงาน และ ชื่อ-สกุล")
	}
	out, warns, seen := []store.Employee{}, []string{}, map[string]int{}
	for i := head + 1; i < len(rows); i++ {
		get := func(k string) string {
			if c, ok := cols[k]; ok && c < len(rows[i]) {
				return strings.TrimSpace(rows[i][c])
			}
			return ""
		}
		code, name := get("code"), strings.TrimSpace(get("prefix")+get("name")+" "+get("last"))
		if code == "" && name == "" {
			continue
		}
		if code == "" || get("name") == "" {
			warns = append(warns, fmt.Sprintf("แถว %d: ไม่มีรหัสหรือชื่อ", i+1))
			continue
		}
		if first, dup := seen[code]; dup {
			warns = append(warns, fmt.Sprintf("แถว %d: รหัส %s ซ้ำกับแถว %d", i+1, code, first))
			continue
		}
		seen[code] = i + 1
		out = append(out, store.Employee{Code: code, Name: name, Department: get("department"), Position: get("position")})
	}
	if len(out) == 0 {
		return nil, warns, errors.New("ไม่พบรายชื่อพนักงานในไฟล์")
	}
	return out, warns, nil
}

func write(sheetName string, widths []float64, rows [][]any) ([]byte, error) {
	f := excelize.NewFile()
	defer f.Close()
	if err := f.SetSheetName("Sheet1", sheetName); err != nil {
		return nil, err
	}
	for i, r := range rows {
		cell, _ := excelize.CoordinatesToCellName(1, i+1)
		if err := f.SetSheetRow(sheetName, cell, &r); err != nil {
			return nil, err
		}
	}
	for i, w := range widths {
		col, _ := excelize.ColumnNumberToName(i + 1)
		if err := f.SetColWidth(sheetName, col, col, w); err != nil {
			return nil, err
		}
	}
	style, err := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true, Color: "FFFFFF"}, Fill: excelize.Fill{Type: "pattern", Pattern: 1, Color: []string{"0D3B33"}}})
	if err != nil {
		return nil, err
	}
	last, _ := excelize.CoordinatesToCellName(len(widths), 1)
	if err := f.SetCellStyle(sheetName, "A1", last, style); err != nil {
		return nil, err
	}
	var buf bytes.Buffer
	err = f.Write(&buf)
	return buf.Bytes(), err
}

func Template() ([]byte, error) {
	return write("รายชื่อพนักงาน", []float64{16, 32, 24, 24}, [][]any{
		{"รหัสพนักงาน", "ชื่อ-สกุล", "แผนก", "ตำแหน่ง"},
		{"000001", "ตัวอย่าง ใจดี", "แผนกตัวอย่าง", "ลบแถวนี้ก่อนใช้งาน"},
	})
}

func Winners(list []store.Winner) ([]byte, error) {
	rows := [][]any{{"ลำดับ", "รางวัล", "รหัสพนักงาน", "ชื่อ-สกุล", "แผนก", "ตำแหน่ง", "สถานะ", "เวลาที่จับ", "ลงชื่อผู้รับ"}}
	for i, w := range list {
		rows = append(rows, []any{i + 1, w.Prize, w.Code, w.Name, w.Department, w.Position, store.StatusLabel(w.Status), w.DrawnAt, ""})
	}
	return write("ผลรางวัล", []float64{8, 32, 16, 32, 24, 24, 18, 27, 28}, rows)
}
