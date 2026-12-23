"use client";
import { useEffect, useRef } from "react";

/* พื้นหลังงานปีใหม่: สายไฟประดับที่มุมบน พลุสองข้างจอ และละอองทองลอยขึ้น
   วางเป็นลูกของ .play หรือ .stage จะอยู่หลังเนื้อหาเสมอ ตรงกลางจอเว้นไว้ให้อ่านตัวหนังสือชัด */

const BULBS = ["#f7b924", "#fffaf0", "#ff8f6b", "#d9a4f0"];
const SPARKS = ["#f7b924", "#ffe49a", "#ff8f6b", "#e3b5f5"];

type Spark = { x: number; y: number; vx: number; vy: number; age: number; life: number; color: string };
type Shell = { x: number; y: number; top: number; speed: number; color: string };

const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];

/** calm: หยุดยิงพลุชุดใหม่ เช่น ตอนกำลังสุ่ม สายตาจะได้อยู่ที่รายชื่อ
    low: แขวนสายไฟต่ำลง สำหรับหน้าที่มีปุ่มอยู่มุมบน */
export default function Festive({ calm = false, low = false }: { calm?: boolean; low?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const quiet = useRef(calm);
  useEffect(() => { quiet.current = calm; }, [calm]);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let w = 0, h = 0, unit = 0, frame = 0, last = 0, clock = 0, next = 0.6, idle = 0;
    let sparks: Spark[] = [];
    let shells: Shell[] = [];
    const dust = Array.from({ length: 46 }, () => ({
      x: Math.random(), y: Math.random(), size: 0.5 + Math.random(), rise: 0.012 + Math.random() * 0.022, phase: Math.random() * 7,
    }));

    // วาดแสงนุ่มของแต่ละสีเก็บไว้ครั้งเดียว แล้วแปะซ้ำ เร็วกว่าไล่สีใหม่ทุกเฟรม
    const halos = new Map<string, HTMLCanvasElement>();
    const halo = (color: string) => {
      let c = halos.get(color);
      if (!c) {
        c = document.createElement("canvas");
        c.width = c.height = 128;
        const k = c.getContext("2d")!;
        const fade = k.createRadialGradient(64, 64, 0, 64, 64, 64);
        fade.addColorStop(0, color); fade.addColorStop(0.12, color + "aa"); fade.addColorStop(0.4, color + "33"); fade.addColorStop(1, color + "00");
        k.fillStyle = fade;
        k.fillRect(0, 0, 128, 128);
        halos.set(color, c);
      }
      return c;
    };
    const glow = (x: number, y: number, r: number, color: string, alpha: number) => {
      g.globalAlpha = Math.max(0, alpha);
      g.drawImage(halo(color), x - r * 5, y - r * 5, r * 10, r * 10);
      g.fillStyle = color;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    };

    /** สายไฟหย่อนระหว่างสองจุด หลอดผลัดกันสว่าง */
    const lights = (x0: number, y0: number, x1: number, y1: number, sag: number, seed: number) => {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + sag * 2;
      g.globalAlpha = 0.55;
      g.strokeStyle = "#1d0629";
      g.lineWidth = Math.max(1.5, unit * 0.2);
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(cx, cy, x1, y1); g.stroke();
      const count = Math.max(4, Math.round(Math.hypot(x1 - x0, y1 - y0) / (unit * 4.2)));
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count, s = 1 - t;
        const x = s * s * x0 + 2 * s * t * cx + t * t * x1;
        const y = s * s * y0 + 2 * s * t * cy + t * t * y1;
        const on = 0.62 + 0.38 * Math.sin(clock * 1.7 + (i + seed) * 2.1);
        glow(x, y + unit * 0.6, unit * 0.42, BULBS[(i + seed) % BULBS.length], on);
      }
    };

    const draw = () => {
      g.clearRect(0, 0, w, h);
      g.globalCompositeOperation = "source-over";
      for (const [side, dir] of [[0, 1], [w, -1]]) {
        const reach = Math.min(w * 0.3, unit * 34);
        lights(side, unit * (low ? 10 : 4), side + dir * reach, -unit * 1.5, unit * (low ? 1.5 : 3), 2);
        lights(side, unit * (low ? 18 : 13), side + dir * reach * 0.42, unit * (low ? 6.6 : 4.4), unit * 1.6, 0);
      }
      g.globalCompositeOperation = "lighter";
      for (const d of dust) {
        const x = (d.x + Math.sin(clock * 0.35 + d.phase) * 0.012) * w;
        glow(x, d.y * h, unit * 0.13 * d.size, SPARKS[0], 0.3 + 0.25 * Math.sin(clock * 1.3 + d.phase * 3));
      }
      g.lineCap = "round";
      for (const s of shells) glow(s.x, s.y, unit * 0.16, s.color, 0.8);
      g.lineWidth = Math.max(1.1, unit * 0.13);
      for (const p of sparks) {
        const left = 1 - p.age / p.life;
        const tail = Math.min(p.age, 0.32); // หางยาวตอนพุ่ง แล้วหดเองเมื่อช้าลง
        const x = p.x - p.vx * tail, y = p.y - p.vy * tail;
        g.strokeStyle = p.color;
        g.globalAlpha = left * 0.28;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(x, y); g.stroke();
        g.globalAlpha = left * 0.6;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo((p.x + x) / 2, (p.y + y) / 2); g.stroke();
        glow(p.x, p.y, unit * 0.1, p.color, left * (0.75 + 0.25 * Math.sin(p.age * 30 + p.life * 90)));
      }
      g.globalAlpha = 1;
    };

    const burst = (s: Shell) => {
      const n = 90, power = unit * (17 + Math.random() * 8), second = pick(SPARKS);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = power * Math.sqrt(1 - Math.random() ** 2 * 0.95); // กระจายแบบทรงกลมที่มองจากด้านหน้า
        sparks.push({ x: s.x, y: s.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: 1.3 + Math.random() * 1.1, color: i % 3 ? s.color : second });
      }
    };

    const step = (dt: number) => {
      clock += dt;
      for (const d of dust) if ((d.y -= d.rise * dt) < -0.02) { d.y = 1.02; d.x = Math.random(); }
      if (clock > next) {
        next = clock + 1.3 + Math.random() * 1.8;
        const across = 0.05 + Math.random() * 0.17;
        if (!quiet.current) shells.push({ x: w * (Math.random() < 0.5 ? across : 1 - across), y: h, top: h * (0.2 + Math.random() * 0.32), speed: h * 0.75, color: pick(SPARKS) });
      }
      shells = shells.filter((s) => {
        s.y -= s.speed * dt;
        if (s.y > s.top) return true;
        burst(s);
        return false;
      });
      const drag = Math.exp(-1.5 * dt);
      sparks = sparks.filter((p) => {
        p.vx *= drag;
        p.vy = p.vy * drag + unit * 5 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        return (p.age += dt) < p.life;
      });
    };

    const loop = (now: number) => {
      step(Math.min(0.05, (now - last) / 1000)); // สลับแท็บกลับมาแล้วภาพไม่กระโดด
      last = now;
      // ตอนวงล้อหมุน วาดเพียงหนึ่งในสามเฟรม ให้เครื่องไปทุ่มกับวงล้อ
      if (!quiet.current || sparks.length || ++idle % 3 === 0) draw();
      frame = requestAnimationFrame(loop);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (still.matches) { sparks = []; shells = []; draw(); return; }
      last = performance.now();
      frame = requestAnimationFrame(loop);
    };
    const resize = () => {
      const ratio = Math.min(devicePixelRatio, 1920 / innerWidth, 2); // จอ 4K ไม่ต้องวาดเต็มความละเอียด
      if (!canvas.clientWidth) return;
      w = canvas.clientWidth; h = canvas.clientHeight;
      unit = Math.max(7, Math.min(w / 100, h / 56));
      canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio);
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    };
    resize();
    start();
    const watch = new ResizeObserver(resize);
    watch.observe(canvas);
    still.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      still.removeEventListener("change", start);
    };
  }, [low]);

  return <canvas ref={ref} className="festive" aria-hidden="true" />;
}
