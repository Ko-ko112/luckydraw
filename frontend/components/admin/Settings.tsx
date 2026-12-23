"use client";
import { useState } from "react";
import { api, time, type AuditEntry } from "@/lib/api";
import { Field, useAdmin, useList } from "./ui";

export default function SettingsTab() {
  const { snap, run, busy } = useAdmin();
  const { list } = useList<AuditEntry>("/audit");
  const [v, setV] = useState(snap.settings);
  const [word, setWord] = useState("");
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[24rem_1fr]">
      <div className="space-y-6">
        <form className="panel space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); void run(() => api("/settings", "PUT", v), "บันทึกแล้ว"); }}>
          <h2 className="font-semibold">ข้อความบนจอเวที</h2>
          <Field label="ชื่องาน"><input className="field" required value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
          <Field label="บรรทัดรอง"><input className="field" value={v.subtitle} onChange={(e) => setV({ ...v, subtitle: e.target.value })} /></Field>
          <button className="btn btn-main" disabled={busy}>บันทึก</button>
        </form>
        <form className="panel space-y-4 p-6" onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api("/reset", "POST", { confirm: word }), "ล้างผลรางวัลแล้ว และสำรองข้อมูลเดิมไว้ในโฟลเดอร์ data")) setWord("");
        }}>
          <h2 className="font-semibold">ล้างผลรางวัลทั้งหมด</h2>
          <p className="text-sm text-muted">ล้างทั้งรางวัลธรรมดาและรางวัลพิเศษ ใช้หลังซ้อมระบบเสร็จ รายชื่อและของรางวัลยังอยู่ครบ ระบบสำรองฐานข้อมูลเดิมให้ก่อนล้าง</p>
          <Field label="พิมพ์ RESET เพื่อยืนยัน"><input className="field" value={word} autoComplete="off" onChange={(e) => setWord(e.target.value)} /></Field>
          <button className="btn btn-danger" disabled={busy || word !== "RESET"}>ล้างผลรางวัล</button>
        </form>
      </div>
      <section className="panel overflow-hidden">
        <h2 className="border-b border-line px-4 py-3 font-semibold">ประวัติการทำงาน (500 รายการล่าสุด)</h2>
        <div className="max-h-[70vh] overflow-auto">
          <table className="table text-sm">
            <tbody>{list?.map((a) => <tr key={a.id}><td className="whitespace-nowrap text-muted">{time(a.at)}</td><td>{a.detail}</td></tr>)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
