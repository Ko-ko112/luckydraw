"use client";
import { useState } from "react";
import { api, imageUrl, MAX_BATCH, num, type Prize } from "@/lib/api";
import { Dialog, Empty, Field, FilePick, useAdmin, useList } from "./ui";

function Form({ init, onClose }: { init: Prize; onClose: () => void }) {
  const { run, busy } = useAdmin();
  const [v, setV] = useState(init);
  const text = (k: "name" | "description" | "sponsor", label: string, required = false) => (
    <Field label={label}><input className="field" required={required} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>
  );
  const int = (k: "quantity" | "batch" | "sortOrder", label: string, min: number, max: number) => (
    <Field label={label}><input className="field" type="number" required min={min} max={max} value={Number.isNaN(v[k]) ? "" : v[k]} onChange={(e) => setV({ ...v, [k]: e.target.valueAsNumber })} /></Field>
  );
  return (
    <Dialog title={init.id ? "แก้ไขรางวัล" : "เพิ่มรางวัล"} onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => api(init.id ? `/prizes/${init.id}` : "/prizes", init.id ? "PUT" : "POST", v), "บันทึกแล้ว")) onClose();
      }}>
        {text("name", "ชื่อรางวัล", true)}
        {text("description", "รายละเอียด")}
        {text("sponsor", "ผู้สนับสนุน")}
        <div className="grid grid-cols-3 gap-3">
          {int("quantity", "จำนวน", 1, 10000)}
          {int("batch", "จับครั้งละ", 1, MAX_BATCH)}
          {int("sortOrder", "ลำดับการจับ", 0, 9999)}
        </div>
        <div className="flex justify-end gap-3"><button type="button" className="btn" onClick={onClose}>ปิด</button><button className="btn btn-main" disabled={busy}>บันทึก</button></div>
      </form>
    </Dialog>
  );
}

export default function Prizes() {
  const { run, busy } = useAdmin();
  const { list } = useList<Prize>("/prizes");
  const [edit, setEdit] = useState<Prize | null>(null);
  const next = Math.max(0, ...(list ?? []).map((p) => p.sortOrder)) + 1;
  return (
    <>
      <div className="mb-4 flex justify-between gap-3">
        <p className="self-center text-muted">เรียงตามลำดับการจับ มักเริ่มจากรางวัลเล็กไปรางวัลใหญ่</p>
        <button className="btn btn-main" onClick={() => setEdit({ id: 0, name: "", description: "", sponsor: "", image: "", quantity: 1, batch: 1, sortOrder: next, drawn: 0 })}>เพิ่มรางวัล</button>
      </div>
      <div className="panel overflow-x-auto">
        {list?.length === 0 ? <Empty>ยังไม่มีของรางวัล กด “เพิ่มรางวัล” เพื่อเริ่ม</Empty> : (
          <table className="table">
            <thead><tr><th>ลำดับ</th><th>รูป</th><th>รางวัล</th><th>จับแล้ว</th><th>ครั้งละ</th><th /></tr></thead>
            <tbody>
              {list?.map((p) => (
                <tr key={p.id}>
                  <td>{p.sortOrder}</td>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <td>{p.image && <img src={imageUrl(p.image)} alt="" className="size-14 rounded object-contain" />}</td>
                  <td><span className="font-semibold">{p.name}</span><span className="block text-sm text-muted">{[p.description, p.sponsor && `สนับสนุนโดย ${p.sponsor}`].filter(Boolean).join(" · ")}</span></td>
                  <td className="whitespace-nowrap">{num(p.drawn)} จาก {num(p.quantity)}</td>
                  <td>{p.batch}</td>
                  <td><div className="flex justify-end gap-2">
                    <FilePick className="btn btn-sm" accept="image/png,image/jpeg,image/webp" onPick={(f) => run(() => api(`/prizes/${p.id}/image`, "POST", f), "อัปโหลดรูปแล้ว")}>{p.image ? "เปลี่ยนรูป" : "ใส่รูป"}</FilePick>
                    {p.image && <button className="btn btn-sm" disabled={busy} onClick={() => run(() => api(`/prizes/${p.id}/image`, "DELETE"), "เอารูปออกแล้ว")}>เอารูปออก</button>}
                    <button className="btn btn-sm" onClick={() => setEdit(p)}>แก้ไข</button>
                    <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => confirm(`ลบรางวัล “${p.name}”?`) && run(() => api(`/prizes/${p.id}`, "DELETE"), "ลบแล้ว")}>ลบ</button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {edit && <Form init={edit} onClose={() => setEdit(null)} />}
    </>
  );
}
