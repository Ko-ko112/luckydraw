"use client";
import { useEffect, useRef, useState } from "react";
import { clunk } from "@/lib/sound";

/**
 * คันโยกข้างเวที ลากลงเกินครึ่งทาง คลิก หรือกด Enter เพื่อเริ่ม
 * ถ้าไม่มี onPull จะเป็นภาพประกอบที่โยกเองเมื่อเริ่มสุ่มจากเครื่องอื่น
 */
export default function Lever({ rolling, disabled, label, onPull }: { rolling: boolean; disabled?: boolean; label?: string; onPull?: () => void }) {
  const [pull, setPull] = useState(0); // 0 = ตั้งขึ้น, 1 = ลงสุด
  const [held, setHeld] = useState(false);
  const from = useRef(0);
  const moved = useRef(false);
  const back = useRef<ReturnType<typeof setTimeout>>(undefined);

  const swing = () => {
    clunk();
    setPull(1);
    clearTimeout(back.current);
    back.current = setTimeout(() => setPull(0), 350);
  };
  const fire = () => { swing(); onPull?.(); };

  useEffect(() => { if (rolling && !onPull) swing(); }, [rolling, onPull]);
  useEffect(() => () => clearTimeout(back.current), []);

  const release = () => {
    if (!held) return;
    setHeld(false);
    if (pull > 0.5) fire();
    else setPull(0);
  };
  const style = { ["--pull" as string]: pull };
  const parts = (
    <>
      <span className="lever-base" />
      <span className="lever-rod" />
      <span className="lever-ball" />
    </>
  );
  if (!onPull) return <div className="lever" style={style} aria-hidden>{parts}</div>;
  return (
    <button type="button" className={`lever ${held ? "held" : ""}`} style={style} disabled={disabled} aria-label={label}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = e.clientY;
        moved.current = false;
        setHeld(true);
      }}
      onPointerMove={(e) => {
        if (!held) return;
        const dy = e.clientY - from.current;
        if (Math.abs(dy) > 6) moved.current = true;
        setPull(Math.min(1, Math.max(0, dy / (e.currentTarget.clientHeight * 0.7))));
      }}
      onPointerUp={release}
      onPointerCancel={() => { setHeld(false); setPull(0); }}
      // การลากก็ทำให้เกิด click ตามมา จึงนับเฉพาะคลิกที่ไม่ได้ลาก
      onClick={() => { if (!moved.current) fire(); moved.current = false; }}
    >
      {parts}
    </button>
  );
}
