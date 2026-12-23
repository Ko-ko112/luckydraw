"use client";
import { useEffect, useState } from "react";
import { api, CHANGED, type Snapshot } from "./api";

/** ถามสถานะเป็นระยะ ใช้บนคลาวด์ คืนฟังก์ชันสำหรับหยุด */
function poll(every: number, onSnap: (s: Snapshot) => void, onOnline: (ok: boolean) => void) {
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;
  let busy = false;
  let again = false;
  let rev = -1;
  const ask = async () => {
    clearTimeout(timer);
    if (busy) { again = true; return; }
    if (!document.hidden) {
      busy = true;
      try {
        const s = await api<Snapshot>("/stage");
        if (stopped) return;
        onOnline(true);
        // rev น้อยกว่าเดิมคือคำตอบเก่าจาก instance อื่น ยกเว้นต่างกันมากแปลว่าเปลี่ยนฐานข้อมูล
        if (s.rev > rev || s.rev < rev - 100) { rev = s.rev; onSnap(s); }
      } catch {
        if (stopped) return;
        onOnline(false);
      } finally {
        busy = false;
      }
    }
    timer = setTimeout(ask, again ? 0 : every);
    again = false;
  };
  void ask();
  window.addEventListener(CHANGED, ask);
  document.addEventListener("visibilitychange", ask);
  return () => {
    stopped = true;
    clearTimeout(timer);
    window.removeEventListener(CHANGED, ask);
    document.removeEventListener("visibilitychange", ask);
  };
}

/** รับสถานะเวทีแบบ realtime และต่อใหม่เองเมื่อหลุด (every ใช้เฉพาะบนคลาวด์) */
export function useStage(every = 1000) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
    if (process.env.LIVE_MODE === "poll") return poll(every, setSnap, setOnline);
    let source: EventSource;
    let retry: ReturnType<typeof setTimeout>;
    let watchdog: ReturnType<typeof setTimeout>;

    const reconnect = () => {
      source.close();
      clearTimeout(watchdog);
      clearTimeout(retry);
      setOnline(false);
      retry = setTimeout(connect, 1500);
    };
    // backend ส่ง heartbeat ทุก 10 วินาที ถ้าเงียบเกินนี้แปลว่าสายค้าง
    const alive = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(reconnect, 25_000);
    };
    const connect = () => {
      source = new EventSource("/api/events");
      alive();
      source.onmessage = (e) => {
        alive();
        setOnline(true);
        setSnap(JSON.parse(e.data));
      };
      source.onerror = reconnect;
    };
    connect();
    return () => {
      source.close();
      clearTimeout(retry);
      clearTimeout(watchdog);
    };
  }, [every]);

  return { snap, online };
}
