// เสียงสังเคราะห์ด้วย Web Audio จึงไม่ต้องมีไฟล์เสียงและใช้ออฟไลน์ได้
let ctx: AudioContext | null = null;

/** ต้องเรียกจากการคลิก ตามกติกาของเบราว์เซอร์ */
export function setSound(on: boolean) {
  if (on) {
    ctx ??= new AudioContext();
    void ctx.resume();
  } else void ctx?.suspend();
}

function note(freq: number, at: number, length: number, volume: number, type: OscillatorType) {
  if (!ctx || ctx.state !== "running") return;
  const t = ctx.currentTime + at;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(volume, t + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + length);
}

export const tick = () => note(620 + Math.random() * 260, 0, 0.05, 0.08, "square");

/** ดึงคันโยก */
export function clunk() {
  note(130, 0, 0.18, 0.3, "square");
  note(85, 0.09, 0.25, 0.3, "square");
}

/** วงล้อหยุดหนึ่งช่อง */
export function land() {
  note(880, 0, 0.4, 0.2, "triangle");
  note(1320, 0.07, 0.5, 0.14, "triangle");
}

export function fanfare() {
  [523, 659, 784, 1047].forEach((f, i) => note(f, i * 0.13, 0.35, 0.2, "triangle"));
  [523, 659, 784, 1047].forEach((f) => note(f, 0.55, 1.6, 0.13, "triangle"));
}
