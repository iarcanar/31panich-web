// ย่อรูปใหญ่อัตโนมัติก่อนอัปโหลด — client-side เท่านั้น (ใช้ canvas / createImageBitmap)
// ห้าม import จาก server component หรือ lib/
//
// กติกา (ดู docs/task-board.md §5):
//   • ด้านยาว ≤ MAX_EDGE และไฟล์ ≤ MAX_ATTACHMENT_MB → ส่งไฟล์เดิมทุกไบต์ ไม่ re-encode
//     (ทีมทำสื่อต้องเอาไปรีทัชต่อ — ไม่ลดคุณภาพโดยไม่จำเป็น)
//   • นอกนั้น → ย่อให้ด้านยาวไม่เกิน MAX_EDGE แล้ว encode ใหม่
//       รูปทึบ (JPEG/HEIC/อื่นๆ)  → JPEG q0.9
//       PNG / WebP (อาจมีพื้นใส)   → WebP q0.92 (คงความโปร่งใส) — browser ที่ encode WebP
//                                    ไม่ได้ (Safari) จะได้ PNG กลับมาเอง ซึ่งก็ยังโปร่งใสอยู่
//   • ไม่มีทางส่งไฟล์เกิน MAX_ATTACHMENT_MB — ถ้ายังใหญ่ ลดคุณภาพ แล้วค่อยลดขนาดทีละขั้น
//   • GIF / SVG ไม่แตะ (ภาพเคลื่อนไหว / เวกเตอร์)
//   • เปิดไฟล์ไม่ได้ (เช่น HEIC บน Chrome) → ส่งไฟล์เดิมถ้าไม่เกินขนาด ไม่งั้นแจ้ง error

import { MAX_ATTACHMENT_MB } from "@/types/task"

/** ด้านยาวสูงสุด (px) ของรูปที่เก็บ — แก้ที่นี่ที่เดียว */
export const MAX_EDGE = 3000

const MAX_BYTES = MAX_ATTACHMENT_MB * 1024 * 1024
/** ชนิดไฟล์ที่ไม่ย่อ — re-encode แล้วเสียของ (GIF เคลื่อนไหว / SVG เวกเตอร์) */
const SKIP_TYPES = new Set(["image/gif", "image/svg+xml"])
/** จำนวนรอบสูงสุดที่ยอมลดขนาดลง (รอบละ 20%) ถ้า encode แล้วยังเกิน MAX_BYTES */
const MAX_SHRINK_ROUNDS = 5

export type PreparedImage =
  | { ok: true; file: File; /** true = ถูกย่อ/encode ใหม่ · false = ไฟล์เดิม */ resized: boolean }
  | { ok: false; error: string }

interface Decoded {
  source: CanvasImageSource
  width: number
  height: number
  release: () => void
}

/** เปิดรูปพร้อมหมุนตาม EXIF — createImageBitmap ก่อน, ไม่ได้ค่อย fallback เป็น <img>
 *  (browser ปัจจุบันหมุน <img> ตาม EXIF ให้เองทั้งตอนแสดงและตอน drawImage) */
async function decode(file: File): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() }
    } catch {
      // Safari รุ่นเก่าไม่รู้จัก "from-image" / บางไฟล์ decode ทางนี้ไม่ได้ → ลอง <img>
    }
  }
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("decode failed"))
      img.src = objectUrl
    })
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty image")
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (err) {
    URL.revokeObjectURL(objectUrl)
    throw err
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/png": "png",
}

/** คงชื่อเดิม เปลี่ยนเฉพาะนามสกุลให้ตรงกับชนิดไฟล์ใหม่ */
function renameFor(name: string, type: string): string {
  const ext = EXT_BY_TYPE[type] ?? "jpg"
  const base = name.replace(/\.[^.]+$/, "") || "image"
  return `${base}.${ext}`
}

/**
 * เตรียมรูป 1 ไฟล์ก่อนอัปโหลด — คืนไฟล์เดิมถ้าไม่จำเป็นต้องย่อ
 * ไม่ throw: ทุกความล้มเหลวกลับมาเป็น `{ ok: false, error }` (ข้อความไทยพร้อมโชว์)
 */
export async function prepareImageForUpload(file: File): Promise<PreparedImage> {
  const tooBig = file.size > MAX_BYTES
  const original: PreparedImage = { ok: true, file, resized: false }
  const cannotShrink: PreparedImage = {
    ok: false,
    error: `รูปใหญ่เกิน ${MAX_ATTACHMENT_MB}MB และเครื่องนี้ย่อไฟล์ชนิดนี้ให้ไม่ได้ — ย่อรูปหรือถ่ายใหม่ก่อน`,
  }

  if (SKIP_TYPES.has(file.type)) return tooBig ? cannotShrink : original

  let decoded: Decoded
  try {
    decoded = await decode(file)
  } catch {
    // เปิดไม่ได้ (เช่น HEIC บน Chrome/Android) — Cloudinary เปิดได้เอง ส่งต้นฉบับไปเลยถ้าไม่เกินขนาด
    return tooBig ? cannotShrink : original
  }

  const canvas = document.createElement("canvas")
  try {
    const longEdge = Math.max(decoded.width, decoded.height)
    if (longEdge <= MAX_EDGE && !tooBig) return original

    const keepAlpha = file.type === "image/png" || file.type === "image/webp"
    const mime = keepAlpha ? "image/webp" : "image/jpeg"
    const qualities = keepAlpha ? [0.92, 0.85] : [0.9, 0.82, 0.74]

    let edge = Math.min(longEdge, MAX_EDGE)
    for (let round = 0; round < MAX_SHRINK_ROUNDS; round++) {
      const scale = edge / longEdge
      const w = Math.max(1, Math.round(decoded.width * scale))
      const h = Math.max(1, Math.round(decoded.height * scale))
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext("2d")
      if (!ctx) break
      if (!keepAlpha) {
        // JPEG ไม่มีพื้นใส — รองพื้นขาวไว้ ไม่งั้นส่วนที่ใสจะกลายเป็นสีดำ
        ctx.fillStyle = "#ffffff"
        ctx.fillRect(0, 0, w, h)
      }
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = "high"
      ctx.drawImage(decoded.source, 0, 0, w, h)

      for (const quality of qualities) {
        const blob = await canvasToBlob(canvas, mime, quality)
        if (!blob) break
        if (blob.size <= MAX_BYTES) {
          const resized = new File([blob], renameFor(file.name, blob.type), {
            type: blob.type,
            lastModified: Date.now(),
          })
          return { ok: true, file: resized, resized: true }
        }
        // ได้ชนิดอื่นกลับมา (Safari: ขอ WebP ได้ PNG) → quality ไม่มีผล ข้ามไปลดขนาดเลย
        if (blob.type !== mime) break
      }
      edge = Math.round(edge * 0.8)
    }
    return tooBig ? cannotShrink : original
  } catch {
    // canvas พัง/หน่วยความจำไม่พอ — อย่าทำให้งานสะดุด ส่งต้นฉบับถ้ายังอยู่ในขนาดที่รับได้
    return tooBig ? cannotShrink : original
  } finally {
    decoded.release()
    // คืนหน่วยความจำ canvas ทันที (iOS Safari จำกัด canvas memory รวมทั้งหน้า)
    canvas.width = 0
    canvas.height = 0
  }
}
