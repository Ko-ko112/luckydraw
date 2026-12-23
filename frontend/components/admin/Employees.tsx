"use client";
import { useState } from "react";
import { api, num, STATUS, type Employee } from "@/lib/api";
import { Dialog, Empty, Field, FilePick, useAdmin, useList } from "./ui";

const BLANK: Employee = { id: 0, code: "", name: "", department: "", position: "", active: true, status: "" };
const PAGE = 100;

function Form({ init, onClose }: { init: Employee; onClose: () => void }) {
  const { run, busy } = useAdmin();
  const [v, setV] = useState(init);
  const text = (k: "code" | "name" | "department" | "position", label: string, required = false) => (
    <Field label={label}><input className="field" required={required} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>
  );
  return (
    <Dialog title={init.id ? "แก้ไขพนักงาน" : "เพิ่มพนักงาน"} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => api(init.id ? `/employees/${init.id}` : "/employees", init.id ? "PUT" : "POST", v), "บันทึกแล้ว")) onClose();
      }}>
        {text("code", "รหัสพนักงาน", true)}
        {text("name", "ชื่อ-สกุล", true)}
        {text("department", "แผนก")}
        {text("position", "ตำแหน่ง")}
        <label className="flex items-center gap-2"><input type="checkbox" className="size-5 accent-brand" checked={v.active} onChange={(e) => setV({ ...v, active: e.target.checked })} /> มีสิทธิ์ลุ้นรางวัล</label>
        <div className="flex justify-end gap-3"><button type="button" className="btn" onClick={onClose}>ปิด</button><button className="btn btn-main" disabled={busy}>บันทึก</button></div>
      </form>
    </Dialog>
  );
}

export default function Employees() {
  const { run, busy } = useAdmin();
  const { list } = useList<Employee>("/employees");
  const [edit, setEdit] = useState<Employee | null>(null);
  const [report, setReport] = useState<{ added: number; updated: number; warnings: string[] } | null>(null);
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const rows = (list ?? []).filter((e) => `${e.name} ${e.code} ${e.department}`.toLowerCase().includes(q.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const at = Math.min(page, pages - 1);
  const upload = (form: FormData) =>
    run(async () => setReport(await api<{ added: number; updated: number; warnings: string[] }>("/employees/import", "POST", form)));

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <input className="field max-w-sm" type="search" aria-label="ค้นหา" placeholder="ค้นหาชื่อ รหัส หรือแผนก" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        <div className="ml-auto flex flex-wrap gap-3">
          <a className="btn" href="/api/employees/template">ไฟล์ตัวอย่าง</a>
          <FilePick accept=".xlsx,.csv" onPick={upload}>นำเข้า Excel / CSV</FilePick>
          <button className="btn btn-main" onClick={() => setEdit(BLANK)}>เพิ่มพนักงาน</button>
        </div>
      </div>
      <div className="panel overflow-x-auto">
        {list && rows.length === 0 ? <Empty>{list.length ? "ไม่พบรายการที่ค้นหา" : "ยังไม่มีรายชื่อ นำเข้าจาก Excel ที่มีคอลัมน์ รหัสพนักงาน ชื่อ-สกุล แผนก ตำแหน่ง"}</Empty> : (
          <table className="table">
            <thead><tr><th>รหัส</th><th>ชื่อ-สกุล</th><th>แผนก</th><th>ตำแหน่ง</th><th>มีสิทธิ์</th><th>รางวัลพิเศษ</th><th /></tr></thead>
            <tbody>
              {rows.slice(at * PAGE, (at + 1) * PAGE).map((e) => (
                <tr key={e.id} className={e.active ? "" : "text-muted"}>
                  <td>{e.code}</td><td className="font-semibold">{e.name}</td><td>{e.department}</td><td>{e.position}</td>
                  <td><input type="checkbox" className="size-5 accent-brand" aria-label={`${e.name} มีสิทธิ์ลุ้นรางวัล`} disabled={busy} checked={e.active} onChange={() => run(() => api(`/employees/${e.id}`, "PUT", { ...e, active: !e.active }))} /></td>
                  <td>{e.status && STATUS[e.status]}</td>
                  <td><div className="flex justify-end gap-2">
                    <button className="btn btn-sm" onClick={() => setEdit(e)}>แก้ไข</button>
                    <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => confirm(`ลบ ${e.name} ออกจากรายชื่อ?`) && run(() => api(`/employees/${e.id}`, "DELETE"), "ลบแล้ว")}>ลบ</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>{num(rows.length)} คน</span>
        {pages > 1 && <>
          <button className="btn btn-sm" disabled={at === 0} onClick={() => setPage(at - 1)}>ก่อนหน้า</button>
          <span>หน้า {at + 1} จาก {pages}</span>
          <button className="btn btn-sm" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>ถัดไป</button>
        </>}
        {!!list?.length && <button className="btn btn-sm btn-danger ml-auto" disabled={busy} onClick={() => confirm(`ลบรายชื่อทั้งหมด ${num(list.length)} คน? ย้อนกลับไม่ได้`) && run(() => api("/employees", "DELETE"), "ลบรายชื่อทั้งหมดแล้ว")}>ลบทั้งหมด</button>}
      </div>
      {edit && <Form init={edit} onClose={() => setEdit(null)} />}
      {report && (
        <Dialog title="นำเข้ารายชื่อแล้ว" onClose={() => setReport(null)}>
          <p>เพิ่มใหม่ {num(report.added)} คน อัปเดต {num(report.updated)} คน</p>
          {report.warnings.length > 0 && <>
            <p className="mt-3 font-semibold text-danger">ข้าม {num(report.warnings.length)} แถว</p>
            <ul className="mt-1 max-h-60 overflow-y-auto text-sm">{report.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          </>}
          <div className="mt-5 text-right"><button className="btn btn-main" onClick={() => setReport(null)}>ปิด</button></div>
        </Dialog>
      )}
    </>
  );
}
