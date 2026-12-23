"use client";
import { useState } from "react";
import { api, MAX_BATCH, num, STATUS, type Prize, type Winner } from "@/lib/api";
import { Empty, useAdmin, useList } from "./ui";

export function WinnerActions({ w }: { w: Winner }) {
  const { run, busy } = useAdmin();
  const set = (status: string, ok: string) => run(() => api(`/winners/${w.id}`, "PATCH", { status }), ok);
  if (w.status === "cancelled") return null;
  return (
    <div className="flex justify-end gap-2">
      {w.status === "won" && <button className="btn btn-sm" disabled={busy} onClick={() => set("received", `${w.name} รับรางวัลแล้ว`)}>รับแล้ว</button>}
      {w.status === "received" && <button className="btn btn-sm" disabled={busy} onClick={() => set("won", "เปลี่ยนเป็นรอรับรางวัล")}>ยังไม่รับ</button>}
      {w.status !== "forfeited" && (
        <button className="btn btn-sm btn-danger" disabled={busy}
          onClick={() => confirm(`${w.name} สละสิทธิ์ “${w.prize}”?\nรางวัลจะกลับเข้ากองเพื่อจับใหม่ และผู้นี้จะไม่ถูกจับอีก`) && set("forfeited", "คืนรางวัลเข้ากองแล้ว จับใหม่ได้เลย")}>
          สละสิทธิ์
        </button>
      )}
      <button className="btn btn-sm" disabled={busy}
        onClick={() => confirm(`ยกเลิกผลของ ${w.name}?\nรางวัลจะกลับเข้ากอง และผู้นี้มีสิทธิ์ลุ้นใหม่ การยกเลิกย้อนกลับไม่ได้`) && set("cancelled", "ยกเลิกผลและคืนสิทธิ์แล้ว")}>
        ยกเลิกผล
      </button>
    </div>
  );
}

function Controls({ prize }: { prize: Prize }) {
  const { snap, run, busy } = useAdmin();
  const left = prize.quantity - prize.drawn;
  const max = Math.min(left, snap.eligible, MAX_BATCH);
  const [count, setCount] = useState(prize.batch);
  const n = Math.max(1, Math.min(count, max));
  const rolling = snap.phase === "rolling";

  return (
    <div className="panel p-6">
      <p className="text-muted">{rolling ? "กำลังสุ่มบนจอเวที" : snap.phase === "revealed" ? "ประกาศผลแล้ว" : "แสดงบนจอเวที"}</p>
      <h2 className="font-display text-3xl leading-normal">{prize.name}</h2>
      <p>เหลือ {num(left)} จาก {num(prize.quantity)} รางวัล</p>

      <div className="mt-6 flex flex-wrap items-end gap-4">
        {rolling ? (
          <>
            <button autoFocus className="btn border-danger bg-danger px-12 py-5 text-2xl text-white hover:bg-danger/90" disabled={busy} onClick={() => run(() => api("/draw/stop", "POST"))}>
              หยุดและประกาศผล {num(snap.count)} คน
            </button>
            <button className="btn" disabled={busy} onClick={() => run(() => api("/draw/cancel", "POST"), "หยุดโดยไม่จับรางวัล")}>หยุดโดยไม่จับ</button>
          </>
        ) : max < 1 ? (
          <p className="font-semibold">{left < 1 ? "จับรางวัลนี้ครบแล้ว เลือกรางวัลถัดไปจากรายการ" : "ไม่มีผู้มีสิทธิ์เหลือแล้ว"}</p>
        ) : (
          <>
            <label>
              <span className="mb-1 block text-sm font-semibold">จำนวนที่จับครั้งนี้</span>
              <input className="field w-28 py-4 text-center text-2xl" type="number" min={1} max={max} value={count || ""} onChange={(e) => setCount(e.target.valueAsNumber || 0)} onBlur={() => setCount(n)} />
            </label>
            <button className="btn btn-main px-12 py-5 text-2xl" disabled={busy} onClick={() => run(() => api("/draw/start", "POST", { count: n }))}>
              เริ่มสุ่ม {num(n)} คน
            </button>
            <button className="btn" disabled={busy} onClick={() => run(() => api("/draw/select", "POST", { prizeId: snap.phase === "revealed" ? prize.id : 0 }))}>
              {snap.phase === "revealed" ? "กลับไปหน้ารางวัล" : "จอต้อนรับ"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function Draw() {
  const { snap, run, busy } = useAdmin();
  const { list } = useList<Prize>("/prizes");
  const rolling = snap.phase === "rolling";
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[20rem_1fr]">
      <section className="panel overflow-hidden">
        <h2 className="border-b border-line px-4 py-3 font-semibold">เลือกรางวัล</h2>
        {list?.length === 0 && <Empty>ยังไม่มีของรางวัล เพิ่มได้ที่แท็บ “ของรางวัลพิเศษ”</Empty>}
        <ul className="max-h-[65vh] overflow-y-auto">
          {list?.map((p) => (
            <li key={p.id}>
              <button disabled={busy || rolling} aria-pressed={snap.prize?.id === p.id} onClick={() => run(() => api("/draw/select", "POST", { prizeId: p.id }))}
                className="flex w-full items-center justify-between gap-3 border-b border-line/60 px-4 py-3 text-left hover:bg-wash disabled:opacity-60 aria-pressed:bg-gold/25">
                <span className="font-semibold">{p.name}</span>
                <span className="text-sm whitespace-nowrap text-muted">{p.drawn >= p.quantity ? "ครบแล้ว" : `${num(p.drawn)}/${num(p.quantity)}`}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <div className="min-w-0 space-y-6">
        {snap.prize ? <Controls key={snap.prize.id} prize={snap.prize} /> : (
          <div className="panel"><Empty>จอเวทีแสดงหน้าต้อนรับอยู่ เลือกรางวัลจากรายการเพื่อเริ่ม</Empty></div>
        )}
        {snap.phase === "revealed" && (
          <section className="panel overflow-x-auto">
            <h2 className="px-4 pt-4 font-semibold">ผู้โชคดีรอบล่าสุด</h2>
            <table className="table">
              <tbody>
                {snap.winners.map((w) => (
                  <tr key={w.id} className={w.status === "forfeited" || w.status === "cancelled" ? "text-muted" : ""}>
                    <td>{w.code}</td>
                    <td><span className="font-semibold">{w.name}</span><span className="block text-sm text-muted">{w.department}</span></td>
                    <td className="whitespace-nowrap">{STATUS[w.status]}</td>
                    <td><WinnerActions w={w} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
}
