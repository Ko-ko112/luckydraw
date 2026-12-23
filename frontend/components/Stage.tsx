"use client";
import confetti from "canvas-confetti";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { imageUrl, num, type Snapshot, type Winner } from "@/lib/api";
import { fanfare, setSound } from "@/lib/sound";
import { useStage } from "@/lib/useStage";
import Festive from "./Festive";
import Lever from "./Lever";
import Slots from "./Slots";

export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** จัดคอลัมน์ตามจำนวนคน แล้วย่อตัวอักษรจนฉลากทุกใบพอดีพื้นที่จริงบนจอ */
function Tickets({ count, refit, children }: { count: number; refit?: unknown; children: React.ReactNode }) {
  const grid = useRef<HTMLDivElement>(null);
  const cols = count === 1 ? 1 : count <= 4 ? 2 : count <= 12 ? 3 : count <= 24 ? 4 : 5;

  useLayoutEffect(() => {
    const el = grid.current!;
    const box = el.parentElement!;
    const fit = () => {
      const style = getComputedStyle(box);
      const room = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
      const used = () =>
        [...box.children].reduce((sum, c) => sum + (c as HTMLElement).offsetHeight, 0) + parseFloat(style.rowGap) * (box.children.length - 1);
      const tooWide = () => [...el.querySelectorAll(".ticket b")].some((c) => c.scrollWidth > c.clientWidth);
      let size = count === 1 ? 5.6 : 3.2;
      do {
        el.style.setProperty("--s", `calc(var(--u) * ${size})`);
        size *= 0.95;
      } while (size > 0.5 && (used() > room || tooWide()));
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box);
    void document.fonts.ready.then(fit);
    return () => watch.disconnect();
  }, [count, refit]);

  return (
    <div
      ref={grid}
      className="grid w-full shrink-0 justify-center"
      style={{
        gridTemplateColumns: `repeat(${cols}, minmax(0, calc(var(--u) * ${count === 1 ? 66 : 90 / cols})))`,
        gap: `calc(var(--u) * ${count > 12 ? 0.5 : 1})`,
      }}
    >
      {children}
    </div>
  );
}

/** ขึ้นบรรทัดใหม่ได้เฉพาะระหว่างคำ ไม่ตัดกลางนามสกุล */
export const Name = ({ text }: { text: string }) => (
  <b>{text.split(" ").map((word, i) => <Fragment key={i}>{i > 0 && " "}<span>{word}</span></Fragment>)}</b>
);

const isOut = (w: Winner) => w.status === "forfeited" || w.status === "cancelled";

function Winners({ snap, onPick }: { snap: Snapshot; onPick?: (w: Winner) => void }) {
  const step = Math.min(0.25, 2.5 / snap.winners.length);
  return (
    <Tickets count={snap.winners.length} refit={snap.winners.filter(isOut).length}>
      {snap.winners.map((w, i) => {
        const out = isOut(w);
        // คง element เดิมไว้ทุกสถานะ ไม่เช่นนั้นแอนิเมชันเปิดฉลากจะเล่นซ้ำ
        const pick = onPick && w.status === "won" ? {
          role: "button", tabIndex: 0, "aria-label": `ข้าม ${w.name}`,
          onClick: () => onPick(w),
          onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(w); } },
        } : null;
        return (
          <div key={w.id} {...pick} className={`ticket reveal ${out ? "out" : ""} ${pick ? "pick" : ""}`} style={{ animationDelay: `${i * step}s` }}>
            <Name text={w.name} />
            {out && <small>ไม่อยู่ / สละสิทธิ์</small>}
          </div>
        );
      })}
    </Tickets>
  );
}

export function celebrate() {
  fanfare();
  if (calm()) return;
  const colors = ["#f7b924", "#c78be0", "#fffaf0", "#ffe08a"];
  const end = Date.now() + 2500;
  const frame = () => {
    confetti({ particleCount: 5, angle: 60, spread: 60, startVelocity: 65, origin: { x: 0, y: 0.8 }, colors });
    confetti({ particleCount: 5, angle: 120, spread: 60, startVelocity: 65, origin: { x: 1, y: 0.8 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  };
  frame();
}

export default function Stage({ controls, onPick }: { onPick?: (w: Winner) => void; controls?: (snap: Snapshot, skip: (() => void) | null) => React.ReactNode }) {
  const { snap, online } = useStage();
  const [sound, toggle] = useState(false);
  const last = useRef<string | null>(null);
  // วงล้อยังหมุนต่อหลังได้ผลแล้ว จนกว่าจะหยุดครบทุกช่อง
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    if (!snap) return;
    // ฉลองเฉพาะตอนเปลี่ยนจากสุ่มเป็นประกาศผล ไม่ใช่ตอนรีเฟรชหน้า
    if (snap.phase === last.current) return;
    if (snap.phase === "rolling") setSpinning(!calm());
    else if (snap.phase !== "revealed") setSpinning(false);
    else if (last.current === "rolling" && calm()) celebrate();
    if (snap.phase !== "revealed") confetti.reset();
    last.current = snap.phase;
  }, [snap]);

  if (!snap)
    return <main className="stage place-items-center text-2xl"><span /> {online ? "กำลังเชื่อมต่อ…" : "เชื่อมต่อ backend ไม่ได้ กำลังลองใหม่…"}</main>;

  const { phase, prize, settings } = snap;
  const settling = phase === "revealed" && spinning;
  const finish = () => { setSpinning(false); celebrate(); };
  const big = (n: number) => ({ fontSize: `calc(var(--u) * ${n})`, lineHeight: 1.45 });

  return (
    <main className={`stage ${phase !== "idle" && prize ? "with-lever" : ""}`}>
      <Festive calm={phase === "rolling" || settling} />
      {!controls && phase !== "idle" && prize && <Lever rolling={phase === "rolling"} />}
      <header className="stage-head">
        {phase !== "idle" && <h1>{settings.title} <span>{settings.subtitle}</span></h1>}
      </header>

      <section className="flex min-h-0 flex-col items-center justify-center" style={{ gap: "calc(var(--u) * 1.2)", padding: "calc(var(--u) * 0.5) calc(var(--u) * 4)" }}>
        {phase === "idle" || !prize ? (
          <div className="text-center">
            <p style={big(3)} className="font-semibold text-gold">{controls ? "รางวัลพิเศษ" : "การไฟฟ้าส่วนภูมิภาค"}</p>
            <h1 style={big(7)} className="font-display">{settings.title}</h1>
            <p style={big(4)} className="font-display">{settings.subtitle}</p>
            <p style={{ ...big(1.8), marginTop: "calc(var(--u) * 2)" }}>
              {num(snap.prizes)} รางวัล ผู้มีสิทธิ์ลุ้น {num(snap.eligible)} คน
            </p>
          </div>
        ) : phase === "ready" ? (
          <div className="flex items-center justify-center" style={{ gap: "calc(var(--u) * 5)" }}>
            {prize.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl(prize.image)} alt="" className="bg-paper object-contain" style={{ width: "calc(var(--u) * 34)", height: "calc(var(--u) * 34)", padding: "calc(var(--u) * 1)", borderRadius: "calc(var(--u) * 1)" }} />
            )}
            <div className={prize.image ? "max-w-[50vw]" : "text-center"}>
              <p style={big(2.2)} className="font-semibold text-gold">รางวัลต่อไป</p>
              <h2 style={big(prize.image ? 5 : 7)} className="font-display">{prize.name}</h2>
              {prize.description && <p style={big(2)}>{prize.description}</p>}
              <p style={{ ...big(2.4), marginTop: "calc(var(--u) * 1.5)" }}>
                {prize.drawn >= prize.quantity ? "จับครบแล้ว" : `เหลือ ${num(prize.quantity - prize.drawn)} จาก ${num(prize.quantity)} รางวัล`}
              </p>
              {prize.sponsor && <p style={big(1.7)}>สนับสนุนโดย {prize.sponsor}</p>}
            </div>
          </div>
        ) : (
          <>
            <div className="shrink-0 text-center" aria-live="polite">
              <p style={big(1.7)} className="font-semibold text-gold">{phase === "rolling" || settling ? "กำลังสุ่มผู้โชคดี" : "ขอแสดงความยินดี"}</p>
              <h2 style={big(3.2)} className="font-display">{prize.name}</h2>
            </div>
            {spinning ? <Tickets key={snap.count} count={snap.count}><Slots count={snap.count} winners={snap.winners} onDone={finish} /></Tickets>
              : phase === "rolling" ? <p style={big(3)}>…</p> : <Winners snap={snap} onPick={onPick} />}
          </>
        )}
      </section>

      <footer>
        {controls?.(snap, settling ? finish : null)}
        <div className="flex items-center justify-between" style={{ padding: "calc(var(--u) * 1) calc(var(--u) * 2)", fontSize: "max(12px, calc(var(--u) * 1.1))" }}>
        <span>{online ? `จับแล้ว ${num(snap.drawn)} จาก ${num(snap.prizes)} รางวัล` : "การเชื่อมต่อหลุด กำลังต่อใหม่…"}</span>
        <span className="flex gap-4 opacity-60 hover:opacity-100 focus-within:opacity-100">
          <button onClick={() => { setSound(!sound); toggle(!sound); }}>{sound ? "ปิดเสียง" : "เปิดเสียง"}</button>
          <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}>เต็มจอ</button>
        </span>
        </div>
      </footer>
    </main>
  );
}
