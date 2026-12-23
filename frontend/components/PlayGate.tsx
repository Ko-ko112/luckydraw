"use client";
import { useCallback, useEffect, useState } from "react";
import Festive from "@/components/Festive";
import { api, type ApiError } from "@/lib/api";

/** ถามรหัสงานก่อนเข้าหน้าเล่น ถ้า backend ไม่ได้ตั้ง PLAY_CODE จะผ่านทันที */
export default function PlayGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<"check" | "in" | "out" | "down">("check");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const check = useCallback(
    () => api("/auth/play").then(() => setState("in"), (e: ApiError) => {
      setState(e.status === 401 ? "out" : "down");
      if (e.status !== 401) setError(e.message);
    }),
    [],
  );
  useEffect(() => { void check(); }, [check]);

  if (state === "in") return children;
  return (
    <main className="play flex flex-col items-center justify-center gap-[1.5em] p-[1.5em] text-center">
      <Festive />
      <p className="text-[1.6em] font-semibold text-gold">การไฟฟ้าส่วนภูมิภาค</p>
      {state === "check" ? <p>กำลังโหลด…</p> : state === "down" ? (
        <>
          <p role="alert">{error}</p>
          <button className="play-btn" onClick={() => void check()}>ลองใหม่</button>
        </>
      ) : (
        <form className="flex w-full max-w-[24em] flex-col gap-[1em]" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await api("/auth/play", "POST", { password: code.trim() });
            setState("in");
          } catch (err) {
            setError((err as Error).message);
          }
          setBusy(false);
        }}>
          <label>
            <span className="mb-[0.5em] block font-display text-[1.8em] leading-normal">ใส่รหัสงาน</span>
            <input className="w-full rounded-[0.5em] bg-white px-[0.8em] py-[0.6em] text-center text-[1.4em] text-ink" type="password" autoComplete="off" autoFocus required value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          {error && <p role="alert" className="rounded-[0.5em] bg-danger px-[1em] py-[0.5em] font-semibold">{error}</p>}
          <button className="play-btn text-[1.3em]" disabled={busy}>เข้าสู่งาน</button>
        </form>
      )}
    </main>
  );
}
