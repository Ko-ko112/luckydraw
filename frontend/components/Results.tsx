"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, num, type Chain, type Winner } from "@/lib/api";
import { spinMs } from "@/lib/slot";
import { useStage } from "@/lib/useStage";

export default function Results() {
  const { snap } = useStage(10_000);
  const [list, setList] = useState<Winner[] | null>(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");

  const phase = useRef<string | null>(null);
  const holdUntil = useRef(0);

  useEffect(() => {
    if (!snap) return;
    // รอวงล้อบนเวทีหยุดครบก่อน หน้านี้จะได้ไม่เฉลยก่อนเวที
    if (phase.current === "rolling" && snap.phase === "revealed") holdUntil.current = Date.now() + spinMs(snap.count);
    phase.current = snap.phase;
    const load = () => {
    Promise.all([api<Winner[]>("/results"), api<Chain>("/chain")]).then(([special, chain]) => {
      const normal = chain.links.map((l): Winner => ({
        ...l.winner, id: -l.id, prizeId: 0, prize: "รางวัลธรรมดา", position: "", status: "won", drawnAt: l.drawnAt,
      }));
      setList([...special, ...normal]); setError("");
    }, (e: Error) => setError(e.message));
    };
    const t = setTimeout(load, Math.max(0, holdUntil.current - Date.now()));
    return () => clearTimeout(t);
  }, [snap]);

  const groups = useMemo(() => {
    const key = q.trim().toLowerCase();
    const map = new Map<number, Winner[]>();
    for (const w of list ?? [])
      if (`${w.name} ${w.code} ${w.department}`.toLowerCase().includes(key)) map.set(w.prizeId, [...(map.get(w.prizeId) ?? []), w]);
    return [...map.values()];
  }, [list, q]);

  return (
    <main className="mx-auto max-w-2xl px-4 pb-16">
      <header className="py-8">
        <h1 className="font-display text-3xl leading-normal text-brand">ประกาศผลรางวัล</h1>
        <p className="text-muted">{snap ? `${snap.settings.title} ${snap.settings.subtitle}` : "\u00a0"}</p>
      </header>
      <input className="field text-lg" type="search" aria-label="ค้นหา" placeholder="ค้นหาชื่อ รหัส หรือแผนก" value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <p role="alert" className="mt-4 text-danger">{error}</p>}
      {list && groups.length === 0 && (
        <p className="py-12 text-center text-muted">{q ? `ไม่พบ “${q}” ในรายชื่อผู้ได้รับรางวัล` : "ยังไม่มีผลรางวัล หน้านี้จะอัปเดตเองเมื่อเริ่มจับ"}</p>
      )}
      {groups.map((g) => (
        <section key={g[0].prizeId} className="mt-8">
          <h2 className="flex justify-between gap-4 border-b-2 border-brand pb-2 text-lg font-semibold">
            {g[0].prize} <span className="font-normal whitespace-nowrap text-muted">{num(g.length)} คน</span>
          </h2>
          <ul>
            {g.map((w) => (
              <li key={w.id} className="flex justify-between gap-4 border-b border-line py-3">
                <span>{w.name}<span className="block text-sm text-muted">{w.department}</span></span>
                <span className="text-muted">{w.code}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
