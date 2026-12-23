"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, MAX_BATCH, num, type Prize, type Snapshot, type Winner } from "@/lib/api";
import { SPIN } from "@/lib/slot";
import Lever from "./Lever";
import Stage from "./Stage";

type Actions = {
  busy: boolean;
  error: string;
  setError: (text: string) => void;
  send: (path: string, body?: unknown) => Promise<boolean>;
  skipping: boolean; // กำลังเลือกคนที่ไม่อยู่
  setSkipping: (on: boolean) => void;
  skipWinner: (w: Winner) => void;
};

function Controls({ snap, finish, act, settle }: { snap: Snapshot; finish: (() => void) | null; act: Actions; settle: (left: number) => void }) {
  const { busy, error, setError, send, skipping, setSkipping, skipWinner } = act;
  const [prizes, setPrizes] = useState<Prize[] | null>(null);
  const [count, setCount] = useState<number | null>(null); // null = ใช้ค่าที่ตั้งไว้กับรางวัล
  const { phase, prize } = snap;

  useEffect(() => {
    api<Prize[]>("/prizes").then(setPrizes, (e: Error) => setError(e.message));
  }, [snap, setError]);

  const [auto, setAuto] = useState(false); // ดึงคันโยกจากจอนี้ จึงสั่งหยุดเองเมื่อครบเวลา

  useEffect(() => {
    if (!auto || phase !== "rolling") return;
    // ถ้าสั่งหยุดไม่สำเร็จ ปุ่มหยุดจะกลับมาให้กดเอง
    const t = setTimeout(() => void send("stop").then(() => setAuto(false)), SPIN * 1000);
    return () => clearTimeout(t);
  }, [auto, phase, send]);
  const select = (prizeId: number) => { setCount(null); setSkipping(false); void send("select", { prizeId }); };

  const max = prize ? Math.min(prize.quantity - prize.drawn, snap.eligible, MAX_BATCH) : 0;
  const present = snap.winners.filter((w) => w.status === "won");
  // มีคนถูกข้ามในรอบนี้ ให้รอบถัดไปจับแทนเท่าจำนวนที่ข้าม
  const absent = phase === "revealed" ? snap.winners.filter((w) => w.status === "forfeited" || w.status === "cancelled").length : 0;
  const n = Math.max(1, Math.min(count ?? (absent || prize?.batch || 1), max));
  const call = `ดึงคันโยกเพื่อสุ่ม${absent && count === null ? "แทน" : ""} ${num(n)} คน`;

  useEffect(() => settle(present.length), [settle, present.length]);

  const pull = async () => {
    setAuto(true);
    setCount(null);
    if (!(await send("start", { count: n }))) setAuto(false);
  };

  return (
    <div className="flex flex-wrap items-center justify-center gap-[0.8em] px-[1.5em]" style={{ fontSize: "max(15px, calc(var(--u) * 1.3))" }}>
      {error && <p role="alert" className="w-full text-center"><span className="rounded-[0.4em] bg-danger px-[1em] py-[0.4em] font-semibold">{error}</span></p>}
      {phase === "idle" || !prize ? (
        prizes?.length === 0 ? <p>ยังไม่มีของรางวัลพิเศษ ให้ผู้ดูแลเพิ่มของรางวัลก่อน</p> : (
          <div className="flex max-h-[30vh] flex-wrap justify-center gap-[0.6em] overflow-y-auto p-[0.3em]">
            {prizes?.map((p) => {
              const left = p.quantity - p.drawn;
              return (
                <button key={p.id} className="play-btn" disabled={busy || left < 1} onClick={() => select(p.id)}>
                  {p.name} <span className="font-normal">{left < 1 ? "ครบแล้ว" : `เหลือ ${num(left)}`}</span>
                </button>
              );
            })}
          </div>
        )
      ) : phase === "rolling" ? (
        <>
          {!auto && <button autoFocus className="play-btn text-[1.4em]" disabled={busy} onClick={() => send("stop")}>หยุดและประกาศผล</button>}
          <button className="play-btn quiet" disabled={busy} onClick={() => { setAuto(false); void send("cancel"); }}>หยุดโดยไม่จับ</button>
        </>
      ) : finish ? (
        <button className="play-btn quiet" onClick={finish}>ข้ามไปดูผลทั้งหมด</button>
      ) : skipping && present.length > 0 ? (
        <>
          {present.length === 1 ? (
            <button className="play-btn text-[1.2em]" disabled={busy} onClick={() => skipWinner(present[0])}>ยืนยันข้าม {present[0].name}</button>
          ) : <p className="text-[1.3em] font-semibold text-gold">แตะชื่อคนที่ไม่อยู่</p>}
          <button className="play-btn quiet" onClick={() => setSkipping(false)}>เสร็จ</button>
        </>
      ) : (
        <>
          {max > 0 ? (
            <>
              <label className="flex items-center gap-[0.5em]">
                จำนวนคน
                <input type="number" min={1} max={max} value={count === null ? n : count || ""} onChange={(e) => setCount(e.target.valueAsNumber || 0)} onBlur={() => setCount(n)}
                  className="w-[4.5em] rounded-[0.4em] bg-white px-[0.5em] py-[0.5em] text-center text-ink" />
              </label>
              <p className="text-[1.3em] font-semibold text-gold">{call}</p>
            </>
          ) : <p>{prize.drawn >= prize.quantity ? "จับรางวัลนี้ครบแล้ว" : "ไม่มีผู้มีสิทธิ์เหลือแล้ว"}</p>}
          {phase === "revealed" && present.length > 0 && <button className="play-btn quiet" disabled={busy} onClick={() => setSkipping(true)}>ข้ามรายชื่อ (ไม่อยู่/สูงกว่าระดับ 8)</button>}
          <button className="play-btn quiet" disabled={busy} onClick={() => select(0)}>เลือกรางวัลอื่น</button>
        </>
      )}
      {phase !== "idle" && prize && (
        <Lever rolling={phase === "rolling"} disabled={busy || phase === "rolling" || !!finish || (skipping && present.length > 0) || max < 1} label={call} onPull={pull} />
      )}
      {phase !== "rolling" && !finish && <Link href="/" className="underline underline-offset-4">หน้าแรก</Link>}
    </div>
  );
}

export default function Special() {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [skipping, setSkipping] = useState(false);

  const send = useCallback(async (path: string, body?: unknown) => {
    setBusy(true);
    setError("");
    try {
      await api(`/draw/${path}`, "POST", body);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  const skipWinner = (w: Winner) => void send("skip", { winnerId: w.id });
  // ข้ามครบทุกคนแล้ว หรือเริ่มรอบใหม่ ให้ออกจากโหมดเลือกเอง
  const settle = useCallback((left: number) => { if (left === 0) setSkipping(false); }, []);
  const act = { busy, error, setError, send, skipping, setSkipping, skipWinner };

  return (
    <Stage
      onPick={skipping ? skipWinner : undefined}
      controls={(snap, finish) => <Controls snap={snap} finish={finish} act={act} settle={settle} />}
    />
  );
}
