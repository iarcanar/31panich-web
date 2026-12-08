"use client"

import { useEffect, useRef, useState } from "react"
import type { IScannerControls } from "@zxing/browser"
import s from "./catalog.module.css"

export default function CatalogCamera({ onScan, onClose }: { onScan: (value: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const source = video.current!
    let active = true
    let detected = false
    let controls: IScannerControls | undefined
    async function start() {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser")
        if (!active) return
        const reader = new BrowserMultiFormatReader()
        controls = await reader.decodeFromConstraints({ audio: false, video: { facingMode: { ideal: "environment" } } }, source, (result, _error, stream) => {
          if (!active || detected || !result) return
          detected = true
          stream.stop()
          onScan(result.getText())
        })
        if (!active || detected) controls.stop()
      } catch {
        if (active && !detected) setError(true)
      }
    }
    void start()
    return () => {
      active = false
      controls?.stop()
      if (typeof MediaStream !== "undefined" && source.srcObject instanceof MediaStream) {
        source.srcObject.getTracks().forEach((track) => track.stop())
      }
    }
  }, [onScan])

  return (
    <div className={s.camera}>
      <video ref={video} autoPlay muted playsInline aria-label="กล้องสำหรับอ่านบาร์โค้ดและ QR" hidden={error} />
      {error && <p role="alert">เปิดกล้องไม่สำเร็จ ตรวจสิทธิ์กล้อง หรือใช้ช่องกรอกบาร์โค้ดได้เลย</p>}
      <button className={s.outline} type="button" onClick={onClose}>ปิดกล้อง</button>
    </div>
  )
}
