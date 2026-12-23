"use client";
import { useCallback, useEffect, useState } from "react";
import { api, num, time, type Chain } from "@/lib/api";
import { Empty, useAdmin } from "./ui";

export default function ChainTab() {
  const { snap, run, busy, say } = useAdmin();
  const [chain, setChain] = useState<Chain | null>(null);
  const [q, setQ] = useState("");
  const load = useCallback(() => api<Chain>("/chain").then(setChain, (e: Error) => say(e.message, true)), [say]);
  useEffect(() => { void load(); }, [load, snap]);

  const rows = (chain?.links ?? [])
    .map((l, i) => ({ ...l, n: i + 1 }))
    .filter((l) => `${l.drawer.name} ${l.drawer.code} ${l.winner.name} ${l.winner.code} ${l.winner.department}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input className="field max-w-sm" type="search" aria-label="ค้นหา" placeholder="ค้นหาชื่อหรือรหัส" value={q} onChange={(e) => setQ(e.target.value)} />
        {chain && <p className="text-muted">จับแล้ว {num(chain.links.length)} คน เหลือ {num(chain.remaining)} คน</p>}
        <a className="btn ml-auto" href="/api/winners/export">ดาวน์โหลด Excel</a>
      </div>
      <div className="panel overflow-x-auto">
        {chain && rows.length === 0 ? <Empty>{chain.links.length ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีการจับรางวัลธรรมดา"}</Empty> : (
          <table className="table">
            <thead><tr><th>ลำดับ</th><th>ผู้จับ</th><th>ผู้ได้รางวัล</th><th>แผนก</th><th>เวลาที่จับ</th><th /></tr></thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id}>
                  <td>{num(l.n)}</td>
                  <td>{l.drawer.name}<span className="block text-sm text-muted">{l.drawer.code}</span></td>
                  <td><span className="font-semibold">{l.winner.name}</span><span className="block text-sm text-muted">{l.winner.code}</span></td>
                  <td>{l.winner.department}</td>
                  <td className="text-sm whitespace-nowrap">{time(l.drawnAt)}</td>
                  <td className="text-right"><button className="btn btn-sm btn-danger" disabled={busy}
                    onClick={() => confirm(`ยกเลิกรายการที่ ${l.n}?\nชื่อ ${l.winner.name} จะกลับเข้ากองและถูกจับได้อีก`) && run(() => api(`/chain/${l.id}`, "DELETE"), "ยกเลิกและคืนชื่อเข้ากองแล้ว")}>ยกเลิก</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
