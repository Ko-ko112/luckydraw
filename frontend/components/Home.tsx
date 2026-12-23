"use client";
import Link from "next/link";
import Festive from "@/components/Festive";
import { useStage } from "@/lib/useStage";

const MODES = [
  ["/normal", "จับรางวัลธรรมดา"],
  ["/special", "จับรางวัลพิเศษ"],
];

export default function Home() {
  const { snap, online } = useStage(10_000);
  return (
    <main className="play flex flex-col items-center justify-center gap-[2.5em] p-[1.5em] text-center">
      <Festive />
      <header>
        <p className="text-[1.6em] font-semibold text-gold">การไฟฟ้าส่วนภูมิภาค</p>
        <h1 className="font-display text-[clamp(2em,8vw,5em)] leading-normal">{snap?.settings.title ?? "งานเลี้ยงปีใหม่ ฝลส."}</h1>
        <p className="font-display text-[2em] leading-normal">{snap?.settings.subtitle ?? "ประจำปี 2570"}</p>
      </header>
      <nav className="grid w-full max-w-[56em] gap-[1.5em] sm:grid-cols-2">
        {MODES.map(([href, title]) => (
          <Link key={href} href={href} className="ticket px-[2em]! py-[1.8em]! transition-transform hover:scale-[1.02] focus-visible:scale-[1.02]">
            <span className="font-display text-[2em] leading-normal">{title}</span>
          </Link>
        ))}
      </nav>
      <Link href="/results" className="underline underline-offset-4">ดูผลรางวัลทั้งหมด</Link>
      {!online && <p role="alert">เชื่อมต่อระบบไม่ได้ กำลังลองใหม่…</p>}
    </main>
  );
}
