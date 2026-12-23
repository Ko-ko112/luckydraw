"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, type Snapshot } from "@/lib/api";

type Ctx = {
  snap: Snapshot;
  /** รันคำสั่ง แสดงผลสำเร็จ/ผิดพลาด และคืน true เมื่อสำเร็จ */
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
  busy: boolean;
  say: (text: string, bad?: boolean) => void;
};
export const AdminContext = createContext<Ctx | null>(null);
export const useAdmin = () => {
  const c = useContext(AdminContext);
  if (!c) throw new Error("useAdmin ต้องอยู่ใน Admin");
  return c;
};

/** โหลดรายการ และโหลดใหม่ทุกครั้งที่ระบบมีการเปลี่ยนแปลง */
export function useList<T>(path: string) {
  const { snap, say } = useAdmin();
  const [list, setList] = useState<T[] | null>(null);
  const load = useCallback(
    () => api<T[]>(path).then(setList, (e: Error) => say(e.message, true)),
    [path, say],
  );
  useEffect(() => {
    void load();
  }, [load, snap]);
  return { list, load };
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={(e) => { e.preventDefault(); onClose(); }} className="m-auto w-full max-w-lg rounded-xl p-6 text-ink backdrop:bg-brand-deep/60">
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="px-6 py-14 text-center text-muted">{children}</div>;
}

export function FilePick({ accept, onPick, children, className = "btn" }: { accept: string; onPick: (f: FormData) => void; children: React.ReactNode; className?: string }) {
  const { busy } = useAdmin();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={() => ref.current?.click()}>{children}</button>
      <input ref={ref} type="file" accept={accept} hidden onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file) return;
        const form = new FormData();
        form.append("file", file);
        onPick(form);
      }} />
    </>
  );
}
