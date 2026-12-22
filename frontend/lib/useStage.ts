"use client";
import { useEffect, useState } from "react";
import type { Snapshot } from "./api";

/** รับสถานะเวทีแบบ realtime และต่อใหม่เองเมื่อหลุด */
export function useStage() {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [online, setOnline] = useState(true);

  useEffect(() => {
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
  }, []);

  return { snap, online };
}
