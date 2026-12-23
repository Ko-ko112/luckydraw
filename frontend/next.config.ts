import path from "node:path";
import type { NextConfig } from "next";

const api = process.env.API_URL ?? "http://127.0.0.1:8080";

// บน Vercel ให้ vercel.json ส่ง /api ไปที่ backend เอง และแต่ละจอถามสถานะเป็นระยะ
// เพราะ function เปิดสายค้างไม่ได้และมีหลาย instance
const cloud = Boolean(process.env.VERCEL);

const config: NextConfig = {
  env: { LIVE_MODE: process.env.LIVE_MODE ?? (cloud ? "poll" : "sse") },
  // เบราว์เซอร์คุยกับ Next.js พอร์ตเดียว แล้วส่งต่อไป Go: ไม่ต้องตั้ง CORS และไม่ต้องเปิดพอร์ต backend
  rewrites: async () => cloud ? [] : [{ source: "/api/:path*", destination: `${api}/api/:path*` }],
  turbopack: { root: path.resolve(import.meta.dirname) },
  poweredByHeader: false,
};

export default config;
