import path from "node:path";
import type { NextConfig } from "next";

const api = process.env.API_URL ?? "http://127.0.0.1:8080";

const config: NextConfig = {
  // เบราว์เซอร์คุยกับ Next.js พอร์ตเดียว แล้วส่งต่อไป Go: ไม่ต้องตั้ง CORS และไม่ต้องเปิดพอร์ต backend
  rewrites: async () => [{ source: "/api/:path*", destination: `${api}/api/:path*` }],
  turbopack: { root: path.resolve(import.meta.dirname) },
  poweredByHeader: false,
};

export default config;
