import type { Metadata, Viewport } from "next";
import "@fontsource/chonburi/400.css";
import "@fontsource/ibm-plex-sans-thai/400.css";
import "@fontsource/ibm-plex-sans-thai/600.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lucky Draw งานเลี้ยงปีใหม่ ฝลส. 2570",
  description: "การไฟฟ้าส่วนภูมิภาค ระบบสุ่มจับรางวัลรายชื่อพนักงาน งานเลี้ยงปีใหม่ ฝลส. ประจำปี 2570",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { themeColor: "#5b1a74" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <body>{children}</body>
    </html>
  );
}
