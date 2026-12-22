"use client";
import { useState } from "react";
import { num, STATUS, time, type Winner, type WinnerStatus } from "@/lib/api";
import { WinnerActions } from "./Draw";
import { Empty, useList } from "./ui";

export default function WinnersTab() {
  const { list } = useList<Winner>("/winners");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"" | WinnerStatus>("");
  const rows = (list ?? []).filter(
    (w) => (!status || w.status === status) && `${w.name} ${w.code} ${w.department} ${w.prize}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <input className="field max-w-sm" type="search" aria-label="ค้นหา" placeholder="ค้นหาชื่อ รหัส แผนก หรือรางวัล" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="field w-auto" aria-label="สถานะ" value={status} onChange={(e) => setStatus(e.target.value as WinnerStatus)}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <a className="btn ml-auto" href="/api/winners/export">ดาวน์โหลด Excel</a>
      </div>
      <div className="panel overflow-x-auto">
        {list && rows.length === 0 ? <Empty>{list.length ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีผลรางวัล"}</Empty> : (
          <table className="table">
            <thead><tr><th>รางวัล</th><th>รหัส</th><th>ชื่อ</th><th>แผนก</th><th>เวลาที่จับ</th><th>สถานะ</th><th /></tr></thead>
            <tbody>
              {rows.map((w) => (
                <tr key={w.id} className={w.status === "cancelled" || w.status === "forfeited" ? "text-muted" : ""}>
                  <td>{w.prize}</td><td>{w.code}</td><td className="font-semibold">{w.name}</td><td>{w.department}</td>
                  <td className="text-sm whitespace-nowrap">{time(w.drawnAt)}</td><td className="whitespace-nowrap">{STATUS[w.status]}</td>
                  <td><WinnerActions w={w} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-sm text-muted">{num(rows.length)} รายการ</p>
    </>
  );
}
