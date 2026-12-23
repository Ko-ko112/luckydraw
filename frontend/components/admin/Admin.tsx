"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, num } from "@/lib/api";
import { useStage } from "@/lib/useStage";
import ChainTab from "./Chain";
import Draw from "./Draw";
import Employees from "./Employees";
import Prizes from "./Prizes";
import SettingsTab from "./Settings";
import { AdminContext } from "./ui";
import WinnersTab from "./Winners";

const TABS = [
  ["draw", "จับรางวัลพิเศษ", Draw],
  ["winners", "ผลรางวัลพิเศษ", WinnersTab],
  ["chain", "ผลรางวัลธรรมดา", ChainTab],
  ["employees", "รายชื่อพนักงาน", Employees],
  ["prizes", "ของรางวัลพิเศษ", Prizes],
  ["settings", "ตั้งค่า", SettingsTab],
] as const;

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="grid min-h-dvh place-items-center bg-brand p-4">
      <form
        className="w-full max-w-sm rounded-xl bg-white p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await api("/auth/login", "POST", { password });
            onDone();
          } catch (err) {
            setError((err as Error).message);
          }
          setBusy(false);
        }}
      >
        <h1 className="font-display text-2xl leading-normal text-brand">Lucky Draw ฝลส.</h1>
        <p className="text-muted">การไฟฟ้าส่วนภูมิภาค</p>
        <label className="mt-6 block">
          <span className="mb-1 block font-semibold">รหัสผ่านผู้ดูแล</span>
          <input className="field" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
        <button className="btn btn-main mt-5 w-full" disabled={busy}>เข้าสู่ระบบ</button>
      </form>
    </main>
  );
}

export default function Admin() {
  const [auth, setAuth] = useState<"check" | "in" | "out" | "down">("check");
  const { snap, online } = useStage();
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("draw");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; bad: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const check = useCallback(
    () => api("/auth/me").then(() => setAuth("in"), (e: ApiError) => setAuth(e.status === 401 ? "out" : "down")),
    [],
  );
  useEffect(() => {
    void check();
  }, [check]);

  const say = useCallback((text: string, bad = false) => {
    clearTimeout(timer.current);
    setToast({ text, bad });
    timer.current = setTimeout(() => setToast(null), bad ? 7000 : 3000);
  }, []);
  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    setToast(null);
    try {
      await fn();
      if (ok) say(ok);
      return true;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuth("out");
      say((e as Error).message, true);
      return false;
    } finally {
      setBusy(false);
    }
  }, [say]);
  const ctx = useMemo(() => snap && { snap, run, busy, say }, [snap, run, busy, say]);

  if (auth === "out") return <Login onDone={() => setAuth("in")} />;
  if (auth === "down")
    return (
      <main className="grid min-h-dvh place-content-center gap-4 text-center">
        <p>เชื่อมต่อ backend ไม่ได้ ตรวจสอบว่าโปรแกรม backend เปิดอยู่</p>
        <button className="btn mx-auto" onClick={check}>ลองใหม่</button>
      </main>
    );
  if (auth === "check" || !ctx || !snap) return <main className="grid min-h-dvh place-items-center text-muted">กำลังเชื่อมต่อ…</main>;

  const Tab = TABS.find((t) => t[0] === tab)![2];
  return (
    <AdminContext.Provider value={ctx}>
      <header className="bg-brand text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-8 gap-y-2 px-6 pt-4">
          <div>
            <p className="font-display text-xl leading-normal">{snap.settings.title} {snap.settings.subtitle}</p>
            <p className="text-sm text-white/75">
              ลุ้นรางวัลพิเศษได้อีก {num(snap.eligible)} จาก {num(snap.total)} คน · รางวัลพิเศษจับแล้ว {num(snap.drawn)} จาก {num(snap.prizes)} รางวัล
            </p>
          </div>
          <nav className="flex gap-4 text-sm">
            <a className="underline underline-offset-4" href="/" target="_blank">หน้าเล่น</a>
            <a className="underline underline-offset-4" href="/stage" target="_blank">จอเวที</a>
            <a className="underline underline-offset-4" href="/results" target="_blank">หน้าประกาศผล</a>
            <button className="underline underline-offset-4" onClick={() => run(async () => { await api("/auth/logout", "POST"); setAuth("out"); })}>ออกจากระบบ</button>
          </nav>
          <div role="tablist" className="-mx-2 flex w-full gap-1 overflow-x-auto">
            {TABS.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className="rounded-t-lg px-4 py-2 font-semibold whitespace-nowrap text-white/80 hover:text-white aria-selected:bg-wash aria-selected:text-ink">
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>
      {!online && <p role="alert" className="bg-danger px-6 py-2 text-center text-white">การเชื่อมต่อหลุด กำลังต่อใหม่ ข้อมูลที่เห็นอาจไม่ล่าสุด</p>}
      <main role="tabpanel" className="mx-auto max-w-7xl px-6 py-6"><Tab /></main>
      <div aria-live="assertive" className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4">
        {toast && <p className={`rounded-lg px-5 py-3 font-semibold text-white shadow-lg ${toast.bad ? "bg-danger" : "bg-brand"}`}>{toast.text}</p>}
      </div>
    </AdminContext.Provider>
  );
}
