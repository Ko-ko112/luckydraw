export type Phase = "idle" | "ready" | "rolling" | "revealed";
export type WinnerStatus = "won" | "received" | "forfeited" | "cancelled";

export type Employee = {
  id: number;
  code: string;
  name: string;
  department: string;
  position: string;
  active: boolean;
  status: "" | WinnerStatus;
};
export type Prize = {
  id: number;
  name: string;
  description: string;
  sponsor: string;
  image: string;
  quantity: number;
  batch: number;
  sortOrder: number;
  drawn: number;
};
export type Winner = {
  id: number;
  prizeId: number;
  prize: string;
  code: string;
  name: string;
  department: string;
  position: string;
  status: WinnerStatus;
  drawnAt: string;
};
export type Snapshot = {
  rev: number;
  settings: { title: string; subtitle: string };
  phase: Phase;
  prize: Prize | null;
  count: number;
  winners: Winner[];
  eligible: number;
  total: number;
  prizes: number;
  drawn: number;
};
export type NameTag = { name: string; department: string };
export type Person = { id: number; code: string; name: string; department: string };
/** รางวัลธรรมดาหนึ่งครั้ง: drawer จับได้ชื่อ winner */
export type Link = { id: number; drawer: Person; winner: Person; drawnAt: string };
export type Chain = { links: Link[]; remaining: number };
export type AuditEntry = { id: number; at: string; action: string; detail: string };

export const MAX_BATCH = 50;
export const STATUS: Record<WinnerStatus, string> = {
  won: "รอรับรางวัล",
  received: "รับแล้ว",
  forfeited: "สละสิทธิ์",
  cancelled: "ยกเลิก",
};

export const CHANGED = "luckydraw:changed";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T = { ok: true }>(path: string, method = "GET", body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body && !isForm ? { "Content-Type": "application/json" } : undefined,
      body: isForm ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("เชื่อมต่อระบบไม่ได้", 0);
  }
  if (res.status === 413) throw new ApiError("ไฟล์ใหญ่เกิน 4 MB", 413);
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? "เชื่อมต่อ backend ไม่ได้", res.status);
  if (method !== "GET") window.dispatchEvent(new Event(CHANGED)); // ให้จอนี้เห็นผลทันที ไม่ต้องรอรอบถัดไป
  return data as T;
}

export const imageUrl = (file: string) => `/api/uploads/${file}`;
export const num = (n: number) => n.toLocaleString("th-TH");
export const time = (iso: string) =>
  new Date(iso).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "medium" });
