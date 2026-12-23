"use client";
import { useEffect } from "react";
import type { NameTag } from "@/lib/api";
import { land, tick } from "@/lib/sound";
import { calm } from "./Stage";

const SLIPS = 12;
const RISE_AT = 0.72; // ช่วงท้ายของเวลาทั้งหมด ฉลากผู้โชคดีลอยขึ้นจากกล่อง ต้องตรงกับ --rise ใน globals.css

/** กล่องจับฉลาก: เขย่า ฉลากกระโดดออก แล้วฉลากทองลอยขึ้น ชื่อบนฉลากเป็นภาพประกอบ ไม่ใช่ผลสุ่ม */
export default function DrawBox({ names, ms }: { names: NameTag[]; ms: number }) {
  useEffect(() => {
    if (calm()) return;
    const rattle = setInterval(tick, 110);
    const rise = setTimeout(() => { clearInterval(rattle); land(); }, ms * RISE_AT);
    return () => { clearInterval(rattle); clearTimeout(rise); };
  }, [ms]);

  return (
    <div className="draw-box" style={{ ["--ms" as string]: `${ms}ms` }} aria-hidden>
      <div className="box-shake">
        <span className="box-back" />
        {Array.from({ length: SLIPS }, (_, i) => (
          <span key={i} className="slip" style={{
            // สลับซ้ายขวา กระจายระยะและความสูงไม่ให้ซ้ำกัน
            ["--x" as string]: `${(i % 2 ? 1 : -1) * (4 + ((i * 5) % 11))}em`,
            ["--y" as string]: `${-(4.5 + ((i * 3) % 6))}em`,
            ["--turn" as string]: `${(i % 2 ? 1 : -1) * (14 + ((i * 11) % 30))}deg`,
            // ห้าใบแรกกระโดดสองรอบ ทุกใบลงหมดก่อนฉลากทองลอยขึ้น
            animationDelay: `${(i * 0.105).toFixed(3)}s`,
            animationIterationCount: i < 5 ? 2 : 1,
          }}>{names.length ? names[i % names.length].name : "\u00a0"}</span>
        ))}
        <span className="slip-lucky" />
        <span className="box-front">
          <svg viewBox="0 0 24 24"><path d="M13.5 2 5 13.5h5.2L9 22l9-12.2h-5.6z" /></svg>
        </span>
      </div>
    </div>
  );
}
