package sheet

import (
	"testing"

	"golang.org/x/text/encoding/charmap"
)

func TestTemplateRoundTrip(t *testing.T) {
	b, err := Template()
	if err != nil {
		t.Fatal(err)
	}
	got, warns, err := ParseEmployees("a.xlsx", b)
	if err != nil || len(warns) != 0 || len(got) != 1 || got[0].Code != "000001" {
		t.Fatalf("%v %v %v", got, warns, err)
	}
}

func TestCSV(t *testing.T) {
	src := "รายชื่อ ฝลส.\nลำดับ,รหัส,คำนำหน้า,ชื่อ,นามสกุล,แผนก\n1,0012,นาย,สมชาย,ใจดี,บัญชี\n2,0012,นาง,ซ้ำ,กัน,บัญชี\n3,,นาย,ไม่มี,รหัส,\n\n4,0013,น.ส.,ก,ข,\n"
	legacy, err := charmap.Windows874.NewEncoder().Bytes([]byte(src))
	if err != nil {
		t.Fatal(err)
	}
	for name, data := range map[string][]byte{"utf8-bom": []byte("\ufeff" + src), "windows-874": legacy} {
		got, warns, err := ParseEmployees("a.csv", data)
		if err != nil || len(got) != 2 || len(warns) != 2 {
			t.Fatalf("%s: %v %v %v", name, got, warns, err)
		}
		if got[0].Name != "นายสมชาย ใจดี" || got[0].Department != "บัญชี" || got[0].Code != "0012" {
			t.Fatalf("%s: %+v", name, got[0])
		}
	}
}

func TestMissingHeader(t *testing.T) {
	if _, _, err := ParseEmployees("a.csv", []byte("a,b\n1,2\n")); err == nil {
		t.Fatal("want error")
	}
	if _, _, err := ParseEmployees("a.xlsx", []byte("junk")); err == nil {
		t.Fatal("want error")
	}
}
