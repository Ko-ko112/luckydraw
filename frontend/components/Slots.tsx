"use client";
import { useEffect, useRef } from "react";
import { api, type NameTag, type Winner } from "@/lib/api";
import { land, tick } from "@/lib/sound";
import { SLOWDOWN, SPEED, stopGap } from "@/lib/slot";

const LOOP = 20; // จำนวนชื่อบนวงล้อหนึ่งรอบ
const ROW = 1.7; // ความสูงต่อชื่อ (em) ต้องตรงกับ .slot-row
const ROWS = Array.from({ length: LOOP + 3 }, (_, j) => j);

type Reel = {
  strip: HTMLElement;
  pos: number; // ชื่อที่อยู่กลางช่อง นับเป็นจำนวนแถว
  stop: { at: number; from: number; dist: number; secs: number; name: string; placed: boolean } | null;
  landed: boolean;
};

/** ย่อชื่อยาวให้พอดีช่อง สระบน-ล่างและวรรณยุกต์ไม่กินความกว้าง */
function write(row: Element, name: string) {
  const span = row.firstElementChild as HTMLElement;
  const width = name.replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, "").length;
  span.textContent = name;
  span.style.fontSize = `min(1em, calc(100cqw / ${(width * 0.72).toFixed(1)}))`;
}

/** แถวที่ j ของแถบแสดงชื่อลำดับ j-1 จึงมีชื่อก่อนหน้าให้เห็นเหนือชื่อแรกเสมอ */
function place(strip: HTMLElement, index: number, name: string) {
  const k = ((index % LOOP) + LOOP) % LOOP;
  for (const j of ROWS) if ((j - 1 + LOOP) % LOOP === k) write(strip.children[j], name);
}

/**
 * วงล้อหนึ่งช่องต่อผู้โชคดีหนึ่งคน หมุนไปเรื่อยๆ จนได้ winners แล้วหยุดทีละช่องที่ชื่อนั้น
 * ผลสุ่มมาจาก backend ชื่ออื่นบนวงล้อเป็นภาพประกอบ
 */
export default function Slots({ count, winners, onDone }: { count: number; winners: Winner[]; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const reels = useRef<Reel[]>([]);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });

  useEffect(() => {
    const strips = [...root.current!.querySelectorAll<HTMLElement>(".slot-strip")];
    reels.current = strips.map((strip) => ({ strip, pos: Math.random() * LOOP, stop: null, landed: false }));
    let live = true;
    api<NameTag[]>("/stage/names").then((names) => {
      if (!live || !names.length) return;
      reels.current.forEach((r, i) => {
        // ไม่เขียนทับชื่อผู้โชคดีที่วางไว้แล้ว
        if (!r.stop?.placed) for (let k = 0; k < LOOP; k++) place(r.strip, k, names[(i * 7 + k) % names.length].name);
      });
    }, () => {});

    let frame = 0;
    let before = performance.now();
    const step = (now: number) => {
      const dt = (now - before) / 1000;
      before = now;
      let lead = true; // เสียงติ๊กตามช่องแรกที่ยังไม่หยุด
      for (const r of reels.current) {
        if (r.landed) continue;
        const old = Math.round(r.pos);
        const s = r.stop;
        if (!s || now < s.at) r.pos += SPEED * dt;
        else {
          if (!s.dist) {
            // เริ่มชะลอด้วยความเร็วเดิมพอดี และลงตรงกลางชื่อ
            s.from = r.pos;
            s.dist = Math.ceil(r.pos + (SPEED * SLOWDOWN) / 3) - r.pos;
            s.secs = (3 * s.dist) / SPEED;
          }
          const t = Math.min(1, (now - s.at) / 1000 / s.secs);
          r.pos = s.from + s.dist * (1 - (1 - t) ** 3);
          const target = Math.round(s.from + s.dist);
          // วางชื่อผู้โชคดีตอนที่แถวนั้นยังอยู่นอกช่อง จึงไม่เห็นชื่อเปลี่ยนกลางอากาศ
          if (!s.placed && target - r.pos < LOOP - 3) { place(r.strip, target, s.name); s.placed = true; }
          if (t === 1) {
            r.pos = target;
            r.landed = true;
            r.strip.parentElement!.classList.add("landed");
            land();
          }
        }
        r.strip.style.transform = `translate3d(0, ${(-(r.pos % LOOP) - 1) * ROW}em, 0)`;
        if (lead && Math.round(r.pos) !== old) tick();
        lead = false;
      }
      if (reels.current.length && reels.current.every((r) => r.landed)) {
        setTimeout(() => live && done.current(), 1500); // ค้างให้เห็นช่องสุดท้ายก่อนเปลี่ยนเป็นหน้าสรุป
        return;
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => { live = false; cancelAnimationFrame(frame); };
  }, []);

  const key = winners.map((w) => w.id).join();
  useEffect(() => {
    const now = performance.now();
    winners.forEach((w, i) => {
      const r = reels.current[i];
      if (r && !r.stop) r.stop = { at: now + stopGap(winners.length) * 1000 * i, from: 0, dist: 0, secs: 0, name: w.name, placed: false };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- เริ่มหยุดเมื่อได้ผลชุดใหม่เท่านั้น
  }, [key]);

  // เห็นชื่อก่อนหน้าและถัดไปเต็มแถวเมื่อจับไม่กี่คน และเห็นบางส่วนเมื่อจับหลายคน
  const peek = count <= 6 ? 1 : count <= 12 ? 0.7 : 0.45;
  return (
    <div ref={root} className="contents" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="ticket slot" style={{ ["--peek" as string]: peek }}>
          <div className="slot-window">
            <div className="slot-strip">
              {ROWS.map((j) => <div key={j} className="slot-row"><span /></div>)}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
