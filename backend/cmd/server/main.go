package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"luckydraw/internal/api"
	"luckydraw/internal/store"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	if err := loadEnv(".env"); err != nil {
		return err
	}
	addr := env("LISTEN_ADDR", "127.0.0.1:8080")
	if port := os.Getenv("PORT"); port != "" { // แพลตฟอร์มคลาวด์กำหนดพอร์ตให้
		addr = ":" + port
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	handler, closeStore, err := setup(ctx)
	if err != nil {
		return err
	}
	defer closeStore()
	srv := &http.Server{Addr: addr, Handler: handler, ReadHeaderTimeout: 10 * time.Second}
	errs := make(chan error, 1)
	go func() { errs <- srv.ListenAndServe() }()
	log.Printf("Lucky Draw API: http://%s", addr)
	select {
	case err := <-errs:
		return err
	case <-ctx.Done():
	}
	sctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return srv.Shutdown(sctx)
}

// setup ใช้ Postgres เมื่อมี DATABASE_URL ไม่เช่นนั้นใช้ SQLite ในเครื่อง
func setup(ctx context.Context) (http.Handler, func(), error) {
	none := func() {}
	url := env("DATABASE_URL", os.Getenv("POSTGRES_URL"))
	cloud := os.Getenv("VERCEL") != ""
	if url == "" && !cloud {
		dir := env("DATA_DIR", "data")
		st, err := store.Open(dir)
		if err != nil {
			return nil, none, err
		}
		password, err := adminPassword(dir)
		if err != nil {
			st.Close()
			return nil, none, err
		}
		return api.New(ctx, st, password, os.Getenv("PLAY_CODE")), func() { st.Close() }, nil
	}
	// เว็บเปิดสู่อินเทอร์เน็ต จึงไม่ยอมทำงานถ้ายังไม่ได้ตั้งรหัสให้ครบ
	password, code := os.Getenv("ADMIN_PASSWORD"), os.Getenv("PLAY_CODE")
	switch {
	case url == "":
		return unready("ยังไม่ได้เชื่อมฐานข้อมูล กรุณาตั้ง DATABASE_URL"), none, nil
	case utf8.RuneCountInString(password) < 12:
		return unready("กรุณาตั้ง ADMIN_PASSWORD อย่างน้อย 12 ตัวอักษร"), none, nil
	case utf8.RuneCountInString(code) < 8:
		return unready("กรุณาตั้ง PLAY_CODE (รหัสงาน) อย่างน้อย 8 ตัวอักษร"), none, nil
	}
	st, err := store.OpenPostgres(url)
	if err != nil {
		return nil, none, err
	}
	return api.New(ctx, st, password, code), func() { st.Close() }, nil
}

func unready(msg string) http.Handler {
	log.Print(msg)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
	})
}

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

// loadEnv อ่าน KEY=VALUE โดยค่าที่ตั้งใน environment อยู่แล้วมีความสำคัญกว่า
func loadEnv(path string) error {
	f, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	defer f.Close()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		line := strings.TrimSpace(strings.TrimPrefix(sc.Text(), "\ufeff"))
		k, v, ok := strings.Cut(line, "=")
		if !ok || strings.HasPrefix(line, "#") {
			continue
		}
		k = strings.TrimSpace(k)
		if _, set := os.LookupEnv(k); !set {
			os.Setenv(k, strings.Trim(strings.TrimSpace(v), `"`))
		}
	}
	return sc.Err()
}

// adminPassword ใช้ ADMIN_PASSWORD ถ้ามี ไม่เช่นนั้นสุ่มครั้งแรกแล้วเก็บเป็นไฟล์
func adminPassword(dir string) (string, error) {
	if p := os.Getenv("ADMIN_PASSWORD"); p != "" {
		return p, nil
	}
	path := filepath.Join(dir, "admin-password.txt")
	b, err := os.ReadFile(path)
	if err == nil {
		if p := strings.TrimSpace(string(b)); p != "" {
			log.Printf("admin password: see %s", path)
			return p, nil
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	p := strings.ToLower(rand.Text()[:12])
	if err := os.WriteFile(path, []byte(p+"\n"), 0o600); err != nil {
		return "", err
	}
	log.Printf("generated admin password, saved to %s", path)
	return p, nil
}
