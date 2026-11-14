"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { cldThumb } from "./status"
import { downloadOne } from "./download"

/** ความกว้างรูปตอนดูเต็มจอ — ใช้ค่าเดียวทั้งระบบ
 *  (ทุกความกว้างที่ไม่ซ้ำ = Cloudinary transformation เพิ่ม 1 ครั้งต่อรูป) */
const LIGHTBOX_W = 1600

/** ระยะปัดขั้นต่ำ (px) ที่นับเป็น "เลื่อนรูป" */
const SWIPE_MIN = 48

export interface LightboxImage {
  /** Cloudinary secure_url ของต้นฉบับ */
  url: string
  /** URL รูปย่อที่หน้าเว็บโหลดไปแล้ว — ใช้เป็นภาพเบลอรองพื้นระหว่างรอรูปใหญ่ */
  thumb: string
  /** ชื่อไฟล์ตอนดาวน์โหลด (จาก attachmentFilename) */
  filename: string
  /** ชื่อรายการที่รูปนี้สังกัด */
  caption: string
  /** "2000×2000 · 320KB" — ว่างได้ถ้าไม่รู้ */
  meta: string
  width?: number
  height?: number
}

export function DownloadIcon({ className = "w-4 h-4" }: { className?: string }) {
  return (
    <svg
      className={`shrink-0 ${className}`}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5M4.5 19.5h15" />
    </svg>
  )
}

function ChevronIcon({ dir }: { dir: "left" | "right" }) {
  return (
    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d={dir === "left" ? "M15.75 19.5L8.25 12l7.5-7.5" : "M8.25 4.5l7.5 7.5-7.5 7.5"}
      />
    </svg>
  )
}

/**
 * ดูรูปเต็มจอ — เลื่อนดูได้ทุกรูปของใบงาน (ข้ามรายการได้)
 *
 * Render ผ่าน portal ไปที่ <body> เสมอ: ถ้าอยู่ในการ์ด จะโดน stacking context / opacity
 * ของการ์ดครอบ และจมอยู่ใต้แถบเมนู admin (sticky z-50) — บั๊กของ lightbox ตัวเดิม
 */
export function TaskLightbox({
  images,
  startIndex,
  label,
  onClose,
}: {
  images: LightboxImage[]
  startIndex: number
  /** หัวเรื่องบนแถบบน + aria-label เช่น "TSK-005 จัดงาน EMTOP" */
  label: string
  onClose: () => void
}) {
  const [index, setIndex] = useState(startIndex)
  // เก็บ "src ที่โหลดเสร็จ/พัง" แทน boolean — เปลี่ยนรูปแล้วสถานะรีเซ็ตเองโดยไม่ต้องมี effect
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null)
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const touchStart = useRef<{ x: number; y: number } | null>(null)

  const count = images.length
  // ใบงานอาจถูกอัปเดตระหว่างเปิดดู (รูปลดลง) — กัน index หลุดช่วง
  const safeIndex = Math.max(0, Math.min(index, count - 1))

  const go = useCallback(
    (delta: number) => {
      if (count < 2) return
      setIndex((i) => (Math.max(0, Math.min(i, count - 1)) + delta + count) % count)
    },
    [count]
  )

  // ล็อก scroll ของหน้า (สูตรเดียวกับ TaskEditor — iOS-safe)
  // ถ้ามี modal ชั้นนอกล็อกไว้แล้ว ข้ามไป ไม่งั้นตอนปิดจะไปปลดล็อกของเขา
  useEffect(() => {
    if (document.body.style.position === "fixed") return
    const scrollY = window.scrollY
    document.body.style.position = "fixed"
    document.body.style.top = `-${scrollY}px`
    document.body.style.width = "100%"
    return () => {
      document.body.style.position = ""
      document.body.style.top = ""
      document.body.style.width = ""
      window.scrollTo(0, scrollY)
    }
  }, [])

  // โฟกัสปุ่มปิดตอนเปิด · คืนโฟกัสให้ปุ่มเดิมตอนปิด
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus({ preventScroll: true })
    return () => previous?.focus({ preventScroll: true })
  }, [])

  // คีย์บอร์ด: Esc ปิด · ←/→ เลื่อนรูป · Tab วนอยู่ในกล่องนี้
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault()
        onClose()
      } else if (e.key === "ArrowLeft") {
        go(-1)
      } else if (e.key === "ArrowRight") {
        go(1)
      } else if (e.key === "Tab") {
        const buttons = rootRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])")
        if (!buttons || buttons.length === 0) return
        const first = buttons[0]
        const last = buttons[buttons.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [go, onClose])

  // โหลดรูปข้างเคียงรอไว้ — กดถัดไปแล้วขึ้นทันที
  const nextUrl = count > 1 ? images[(safeIndex + 1) % count].url : null
  const prevUrl = count > 2 ? images[(safeIndex - 1 + count) % count].url : null
  useEffect(() => {
    for (const url of [nextUrl, prevUrl]) {
      if (url) new Image().src = cldThumb(url, LIGHTBOX_W)
    }
  }, [nextUrl, prevUrl])

  if (typeof document === "undefined" || count === 0) return null

  const current = images[safeIndex]
  const fullSrc = cldThumb(current.url, LIGHTBOX_W)
  const loaded = loadedSrc === fullSrc
  const failed = failedSrc === fullSrc

  // รู้ขนาดต้นฉบับ → ตีกรอบภาพเบลอให้เท่ากับขนาดที่รูปใหญ่จะแสดงจริง รูปจะไม่ "กระโดด" ตอนโหลดเสร็จ
  let placeholderBox: { maxWidth: number; maxHeight: number } | undefined
  if (current.width && current.height) {
    const scale = Math.min(1, LIGHTBOX_W / current.width)
    placeholderBox = {
      maxWidth: Math.round(current.width * scale),
      maxHeight: Math.round(current.height * scale),
    }
  }

  async function handleDownload() {
    if (downloading) return
    setDownloading(true)
    try {
      await downloadOne(current.url, current.filename)
    } finally {
      setDownloading(false)
    }
  }

  function onTouchStart(e: React.TouchEvent) {
    touchStart.current =
      e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null
  }

  function onTouchEnd(e: React.TouchEvent) {
    const start = touchStart.current
    touchStart.current = null
    if (!start || e.changedTouches.length === 0) return
    // กำลังซูมรูปอยู่ (pinch) — การลากคือการเลื่อนดูส่วนที่ซูม ไม่ใช่เปลี่ยนรูป
    const viewport = window.visualViewport
    if (viewport && viewport.scale > 1.01) return
    const dx = e.changedTouches[0].clientX - start.x
    const dy = e.changedTouches[0].clientY - start.y
    if (Math.abs(dx) < SWIPE_MIN || Math.abs(dx) < Math.abs(dy) * 1.5) return
    go(dx < 0 ? 1 : -1)
  }

  const navBtn =
    "absolute top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/60 hover:bg-black/80 border border-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`ดูรูป ${label}`}
      className="fixed inset-0 z-[100] flex flex-col bg-[#08080c] text-white pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
    >
      {/* แถบบน: ลำดับรูป + ชื่อใบงาน + ปิด */}
      <div className="shrink-0 flex items-center gap-3 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))]">
        <span className="shrink-0 text-[17px] font-semibold tabular-nums whitespace-nowrap" aria-live="polite">
          {safeIndex + 1}/{count}
        </span>
        <span className="flex-1 min-w-0 truncate text-[14px] text-[#94a3b8]">{label}</span>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="shrink-0 h-11 px-3 inline-flex items-center gap-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
        >
          <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
          ปิด
        </button>
      </div>

      {/* เวที: แตะพื้นที่ว่างรอบรูป = ปิด · ปัดซ้าย/ขวา = เปลี่ยนรูป */}
      <div
        className="relative flex-1 min-h-0 cursor-zoom-out"
        onClick={onClose}
        onTouchStart={onTouchStart}
        onTouchEnd={onTouchEnd}
      >
        <div className="absolute inset-2 sm:inset-4">
          {/* ระหว่างรอรูปใหญ่: รูปย่อที่โหลดไว้แล้ว (เบลอ) + วงหมุน */}
          {!loaded && !failed && (
            <>
              <img
                key={current.thumb}
                src={current.thumb}
                alt=""
                aria-hidden="true"
                style={placeholderBox}
                onError={(e) => {
                  e.currentTarget.style.visibility = "hidden"
                }}
                className="absolute inset-0 m-auto w-full h-full object-contain blur-md opacity-70 pointer-events-none"
              />
              <span className="absolute inset-0 m-auto w-9 h-9 rounded-full border-2 border-white/20 border-t-white/80 animate-spin pointer-events-none" />
            </>
          )}
          {failed ? (
            <p className="absolute inset-0 flex items-center justify-center text-center px-6 text-[15px] text-[#cbd5e1] th-text pointer-events-none">
              เปิดรูปนี้ไม่ได้ — ลองกด “ดาวน์โหลดต้นฉบับ” ด้านล่าง
            </p>
          ) : (
            <img
              key={fullSrc}
              src={fullSrc}
              alt={current.caption}
              draggable={false}
              onLoad={() => setLoadedSrc(fullSrc)}
              onError={() => setFailedSrc(fullSrc)}
              onClick={(e) => e.stopPropagation()}
              className={`absolute inset-0 m-auto max-w-full max-h-full object-contain cursor-default transition-opacity duration-200 ${
                loaded ? "opacity-100" : "opacity-0"
              }`}
            />
          )}
        </div>

        {count > 1 && (
          <>
            <button
              type="button"
              aria-label="รูปก่อนหน้า"
              onClick={(e) => {
                e.stopPropagation()
                go(-1)
              }}
              className={`${navBtn} left-2 sm:left-4`}
            >
              <ChevronIcon dir="left" />
            </button>
            <button
              type="button"
              aria-label="รูปถัดไป"
              onClick={(e) => {
                e.stopPropagation()
                go(1)
              }}
              className={`${navBtn} right-2 sm:right-4`}
            >
              <ChevronIcon dir="right" />
            </button>
          </>
        )}
      </div>

      {/* แถบล่าง: รูปนี้ของรายการไหน + ขนาดต้นฉบับ + ปุ่มดาวน์โหลด */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center gap-2 px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <div className="flex-1 min-w-0">
          <div className="text-[15px] truncate">{current.caption}</div>
          {current.meta && (
            <div className="text-[13px] text-[#94a3b8] truncate">ต้นฉบับ {current.meta}</div>
          )}
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="shrink-0 h-12 w-full sm:w-auto px-5 inline-flex items-center justify-center gap-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[17px] font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
        >
          <DownloadIcon className="w-5 h-5" />
          {downloading ? "กำลังโหลด..." : "ดาวน์โหลดต้นฉบับ"}
        </button>
      </div>
    </div>,
    document.body
  )
}
