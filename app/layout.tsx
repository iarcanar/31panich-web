import type { Metadata, Viewport } from "next"
import { preload } from "react-dom"
import { Analytics } from "@vercel/analytics/next"
import ImageContextGuard from "@/components/util/ImageContextGuard"
// Self-hosted fonts (Noto Sans Thai / Noto Sans / Prompt) — defines --font-thai,
// --font-latin, --font-display. See header of fonts.css for why not next/font/google.
import "./fonts.css"
import "./globals.css"

// Same files next/font/google used to preload (thai + latin primary subsets).
const FONT_PRELOADS = [
  "/fonts/noto-sans-thai-bfd813093b8ca1bb.woff2",
  "/fonts/noto-sans-dc6d2a64e9dbf3bc.woff2",
  "/fonts/prompt-e3e987fa09b297d7.woff2",
  "/fonts/prompt-5dbc2a3dd809cc2f.woff2",
  "/fonts/prompt-f8854656dce33769.woff2",
  "/fonts/prompt-92974b444de4ee08.woff2",
]

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
}

export const metadata: Metadata = {
  metadataBase: new URL("https://31panich.co.th"),
  title: {
    default: "ร้านสามหนึ่งพานิช | วัสดุก่อสร้าง เครื่องมือช่าง ลพบุรี",
    template: "%s | สามหนึ่งพานิช",
  },
  description:
    "ร้านวัสดุก่อสร้าง เครื่องมือช่าง อุปกรณ์ไฟฟ้า ประปา ครบวงจร จ.ลพบุรี ศูนย์รับผสมสี Beger TOA ตัวแทน Makita Dongcheng(DC) iNGCO EMTOP",
  keywords: [
    "วัสดุก่อสร้าง", "เครื่องมือช่าง", "ลพบุรี", "สีทาบ้าน", "ร้านวัสดุก่อสร้างลพบุรี",
    "Beger", "TOA", "สามหนึ่งพานิช", "31panich", "ร้านสามหนึ่ง",
    "ศูนย์ผสมสี", "Makita", "สว่าน", "เครื่องเจียร", "รับผสมสี",
    "อุปกรณ์ช่าง", "ซ่อมบ้าน", "ประปา", "ไฟฟ้า", "ร้านเครื่องมือช่างลพบุรี",
  ],
  openGraph: {
    type: "website",
    locale: "th_TH",
    siteName: "ร้านสามหนึ่งพานิช",
    images: [{ url: "/banner.webp", width: 1200, height: 600, alt: "ร้านสามหนึ่งพานิช วัสดุก่อสร้าง เครื่องมือช่าง ลพบุรี" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "ร้านสามหนึ่งพานิช | วัสดุก่อสร้าง เครื่องมือช่าง ลพบุรี",
    description: "ร้านวัสดุก่อสร้าง เครื่องมือช่าง อุปกรณ์ไฟฟ้า ประปา ครบวงจร จ.ลพบุรี",
    images: ["/banner.webp"],
  },
  verification: {
    google: "kWYaFy2-JaEjGsKFb4FL8FGqFczYZRLDvrKYdaPVC04",
  },
  robots: { index: true, follow: true },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  for (const href of FONT_PRELOADS) preload(href, { as: "font", type: "font/woff2", crossOrigin: "" })
  return (
    // suppressHydrationWarning: browser extensions inject attributes on <html>
    // (e.g. xk-pk-bridge) before React hydrates — only silences this element's attrs
    <html lang="th" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://res.cloudinary.com" />
        <link rel="preconnect" href="https://i.imgur.com" />
      </head>
      <body><ImageContextGuard />{children}<Analytics /></body>
    </html>
  )
}
