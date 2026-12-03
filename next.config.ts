import type { NextConfig } from "next"
import pkg from "./package.json"

const pad = (n: number) => String(n).padStart(2, "0")
const now = new Date()
const buildDate = `${pad(now.getDate())}.${pad(now.getMonth() + 1)}.${now.getFullYear()}`

// Version source of truth: package.json
// - pkg.version      → frontend (หน้าบ้าน)  e.g. "1.4.9"
// - pkg.adminVersion → backend  (admin)      e.g. "1.0.1"
const nextConfig: NextConfig = {
  devIndicators: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    NEXT_PUBLIC_ADMIN_VERSION: (pkg as unknown as { adminVersion?: string }).adminVersion || "0.0.0",
    NEXT_PUBLIC_BUILD_DATE: buildDate,
  },
  images: {
    remotePatterns: [
      // Medusa backend images
      { protocol: "https", hostname: "*.railway.app" },
      // Cloudinary
      { protocol: "https", hostname: "res.cloudinary.com" },
      // iTOP Plus (สำหรับรูปเดิมที่ migrate มา)
      { protocol: "https", hostname: "itp1.itopfile.com" },
      // Imgur (legacy product images)
      { protocol: "https", hostname: "i.imgur.com" },
      // Vercel Blob (coupon/product uploads)
      { protocol: "https", hostname: "*.public.blob.vercel-storage.com" },
    ],
  },
  async rewrites() {
    return {
      beforeFiles: [{
        source: "/",
        has: [{ type: "host", value: "32\\.31panich\\.co\\.th" }],
        destination: "/branch-32",
      }],
    }
  },
  async headers() {
    return [
      {
        source: "/:path*.(webp|png|jpg|jpeg|svg|ico|woff2)",
        headers: [
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
    ]
  },
}

export default nextConfig
