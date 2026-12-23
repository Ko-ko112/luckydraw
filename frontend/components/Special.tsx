"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, MAX_BATCH, num, type Prize, type Snapshot } from "@/lib/api";
import Stage from "./Stage";

function Controls({ snap }: { snap: Snapshot }) {
  const [prizes, setPrizes] = useState<Prize[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [count, setCount] = useState<number | null>(null); // null = ใช้ค่าที่ตั้งไว้กับรางวัล
  const { phase, prize } = snap;

  useEffect(() => {
    api<Prize[]>("/prizes").then(setPrizes, (e: Error) => setError(e.message));
  }, [snap]);

  const send = async (path: string, body?: unknown) => {
    setBusy(true);
    setError("");
    try {
      await api(`/draw/${path}`, "POST", body);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };
  const select = (prizeId: number) => { setCount(null); void send("select", { prizeId }); };

  const max = prize ? Math.min(prize.quantity - prize.drawn, snap.eligible, MAX_BATCH) : 0;
  const n = Math.max(1, Math.min(count ?? prize?.batch ?? 1, max));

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
          <button autoFocus className="play-btn text-[1.4em]" disabled={busy} onClick={() => send("stop")}>หยุดและประกาศผล</button>
          <button className="play-btn quiet" disabled={busy} onClick={() => send("cancel")}>หยุดโดยไม่จับ</button>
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
              <button key={phase} className="play-btn text-[1.4em]" disabled={busy} onClick={() => send("start", { count: n })}>เริ่มสุ่ม {num(n)} คน</button>
            </>
          ) : <p>{prize.drawn >= prize.quantity ? "จับรางวัลนี้ครบแล้ว" : "ไม่มีผู้มีสิทธิ์เหลือแล้ว"}</p>}
          <button className="play-btn quiet" disabled={busy} onClick={() => select(0)}>เลือกรางวัลอื่น</button>
        </>
      )}
      {phase !== "rolling" && <Link href="/" className="underline underline-offset-4">หน้าแรก</Link>}
    </div>
  );
}

export default function Special() {
  return <Stage controls={(snap) => <Controls snap={snap} />} />;
}
