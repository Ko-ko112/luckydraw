"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, num, time, type Chain, type Link as Draw, type NameTag, type Person } from "@/lib/api";
import { setSound, tick } from "@/lib/sound";
import { useStage } from "@/lib/useStage";
import { calm, celebrate, Name } from "./Stage";

const ROLL_MS = 2600;

function Search({ first, onPick, onCancel }: { first: boolean; onPick: (p: Person) => void; onCancel?: () => void }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ q: string; list: Person[] } | null>(null);
  const [error, setError] = useState("");
  const key = q.trim();

  useEffect(() => {
    if (!key) return;
    let live = true;
    const t = setTimeout(() => {
      api<Person[]>(`/people?q=${encodeURIComponent(key)}`).then(
        (list) => { if (live) { setFound({ q: key, list }); setError(""); } },
        (e: Error) => live && setError(e.message),
      );
    }, 150);
    return () => { live = false; clearTimeout(t); };
  }, [key]);

  const list = key && found ? found.list : [];
  return (
    <form className="w-full max-w-[36em]" onSubmit={(e) => {
      e.preventDefault();
      // Enter เลือกได้เมื่อผลค้นหาเป็นของคำล่าสุด และเหลือคนเดียวหรือรหัสตรงพอดี
      if (found?.q === key && (list.length === 1 || list[0]?.code === key)) onPick(list[0]);
    }}>
      <label>
        <span className="mb-[0.6em] block text-center font-display text-[2em] leading-normal">{first ? "ใครเป็นผู้จับคนแรก" : "เปลี่ยนผู้จับ"}</span>
        <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="พิมพ์ชื่อหรือรหัสพนักงาน"
          className="w-full rounded-[0.5em] bg-white px-[0.8em] py-[0.6em] text-[1.4em] text-ink" />
      </label>
      {error && <p role="alert" className="mt-[0.8em]">{error}</p>}
      {key && found?.q === key && list.length === 0 && <p className="mt-[1em] text-center">ไม่พบ “{key}” ลองพิมพ์เฉพาะชื่อหรือรหัสบางส่วน</p>}
      {list.length > 0 && (
        <ul className="mt-[0.6em] max-h-[45vh] overflow-y-auto rounded-[0.5em] bg-white text-ink">
          {list.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onPick(p)} className="w-full border-b border-line px-[1.1em] py-[0.7em] text-left hover:bg-gold/25 focus-visible:bg-gold/25">
                <span className="font-semibold">{p.name}</span>
                {/* แสดงรหัสเฉพาะคนชื่อซ้ำกัน ไม่เช่นนั้นจะเลือกไม่ถูกคน */}
                {list.some((o) => o.id !== p.id && o.name === p.name) && <span className="block text-[0.85em] text-muted">{p.code}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {onCancel && <p className="mt-[1.2em] text-center"><button type="button" className="play-btn quiet" onClick={onCancel}>กลับ</button></p>}
    </form>
  );
}

function RollingName({ names }: { names: NameTag[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => { setI((n) => n + 1); tick(); }, calm() ? 700 : 80);
    return () => clearInterval(t);
  }, []);
  const n = names[i % (names.length || 1)];
  return <div className="ticket rolling w-full" aria-hidden><b>{n?.name ?? "…"}</b></div>;
}

export default function Normal() {
  const { snap, online } = useStage();
  const [chain, setChain] = useState<Chain | null>(null);
  const [picked, setPicked] = useState<Person | null>(null);
  const [searching, setSearching] = useState(false);
  const [shown, setShown] = useState<Draw | null>(null); // ผลที่เพิ่งประกาศบนจอนี้
  const [names, setNames] = useState<NameTag[]>([]);
  const [rolling, setRolling] = useState(false);
  const [error, setError] = useState("");
  const [sound, setSoundOn] = useState(false);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return; // ระหว่างชื่อวิ่งห้ามอัปเดตประวัติ เพราะจะเฉลยก่อน
    try {
      const c = await api<Chain>("/chain");
      if (!busy.current) setChain(c);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load, snap]);

  const last = chain?.links.at(-1);
  const drawer = picked ?? last?.winner ?? null; // คนที่ถูกจับล่าสุดเป็นผู้จับคนต่อไป
  const result = shown && shown.id === last?.id ? shown : null;

  const draw = async () => {
    if (busy.current || !drawer) return;
    busy.current = true;
    setError("");
    setRolling(true);
    const wait = new Promise((r) => setTimeout(r, ROLL_MS));
    try {
      setNames(await api<NameTag[]>("/chain/names"));
      const link = await api<Draw>("/chain", "POST", { drawerId: drawer.id, after: last?.id ?? 0 });
      await wait;
      setShown(link);
      setChain((c) => c && { links: [...c.links, link], remaining: c.remaining - 1 });
      setPicked(null);
      celebrate();
    } catch (e) {
      setError((e as Error).message);
    }
    busy.current = false;
    setRolling(false);
    void load();
  };

  const done = chain?.remaining === 0;
  return (
    <main className="play flex flex-col lg:h-dvh lg:flex-row">
      <section className="flex min-w-0 flex-1 flex-col p-[1.5em]">
        <header className="flex items-start justify-between gap-[1em]">
          <Link href="/" className="underline underline-offset-4">หน้าแรก</Link>
          <h1 className="text-center font-display text-[1.6em] leading-normal">รางวัลธรรมดา</h1>
          <button onClick={() => { setSound(!sound); setSoundOn(!sound); }}>{sound ? "ปิดเสียง" : "เปิดเสียง"}</button>
        </header>

        <div className="flex flex-1 flex-col items-center justify-center gap-[1.6em] py-[2em] text-center">
          {!chain || !snap ? <p>{error || (online ? "กำลังโหลด…" : "เชื่อมต่อระบบไม่ได้ กำลังลองใหม่…")}</p>
          : snap.total === 0 ? <p className="text-[1.4em]">ยังไม่มีรายชื่อพนักงาน ให้ผู้ดูแลนำเข้ารายชื่อก่อน</p>
          : rolling ? (
            <>
              <p className="text-[1.5em]"><strong>{drawer?.name}</strong> กำลังจับ</p>
              <RollingName names={names} />
            </>
          ) : !done && (searching || !drawer) ? (
            <Search first={!drawer} onPick={(p) => { setPicked(p); setSearching(false); setShown(null); setError(""); }} onCancel={drawer ? () => setSearching(false) : undefined} />
          ) : (
            <>
              {result ? (
                <>
                  <p className="text-[1.5em]" aria-live="polite"><strong>{result.drawer.name}</strong> จับได้</p>
                  <div key={result.id} className="ticket reveal w-full"><Name text={result.winner.name} /></div>
                </>
              ) : !done && drawer && (
                <>
                  <p className="text-[1.5em] font-semibold text-gold">ผู้จับ</p>
                  <div className="ticket w-full"><Name text={drawer.name} /></div>
                </>
              )}
              {done ? <p className="font-display text-[2em] leading-normal">จับครบทุกคนแล้ว</p> : (
                <div className="flex flex-wrap justify-center gap-[0.8em]">
                  <button autoFocus className="play-btn text-[1.6em]" onClick={draw}>{result ? "จับคนต่อไป" : "จับรางวัล"}</button>
                  <button className="play-btn quiet" onClick={() => setSearching(true)}>เปลี่ยนผู้จับ</button>
                </div>
              )}
              {result && !done && <p>ผู้จับคนต่อไป: {result.winner.name}</p>}
            </>
          )}
          {error && chain && <p role="alert" className="rounded-[0.5em] bg-danger px-[1em] py-[0.5em] font-semibold">{error}</p>}
          {!online && chain && <p role="alert">การเชื่อมต่อหลุด กำลังต่อใหม่…</p>}
        </div>
      </section>

      <aside className="flex flex-col bg-paper text-ink lg:w-[24em]">
        <h2 className="border-b border-ink/20 px-[1.2em] py-[0.9em] font-semibold">
          ประวัติการจับ
          <span className="block text-[0.85em] font-normal text-muted">{chain ? `จับแล้ว ${num(chain.links.length)} คน เหลือ ${num(chain.remaining)} คน` : "\u00a0"}</span>
        </h2>
        {chain?.links.length === 0 && <p className="p-[1.2em] text-muted">รายการจะขึ้นที่นี่เมื่อเริ่มจับ</p>}
        <ol className="min-h-0 flex-1 overflow-y-auto">
          {chain?.links.map((l, i) => ({ l, n: i + 1 })).reverse().map(({ l, n }) => (
            <li key={l.id} className="flex gap-[0.8em] border-b border-ink/10 px-[1.2em] py-[0.6em]">
              <span className="w-[2em] shrink-0 text-muted">{num(n)}</span>
              <span className="min-w-0">
                <span className="font-semibold">{l.winner.name}</span>
                <span className="block text-[0.85em] text-muted">จับโดย {l.drawer.name}</span>
                <span className="block text-[0.85em] text-muted">{time(l.drawnAt)}</span>
              </span>
            </li>
          ))}
        </ol>
      </aside>
    </main>
  );
}
