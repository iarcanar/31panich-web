"use client"

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react"
import s from "./photo-lightbox.module.css"

type View = { src: string; label: string }
const PhotoViewer = createContext<(view: View) => void>(() => {})

export function PhotoLightbox({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [photo, setPhoto] = useState<View | null>(null)
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading")
  const [attempt, setAttempt] = useState(0)

  const show = useCallback((view: View) => {
    setStatus("loading")
    setPhoto(view)
    dialog.current?.showModal()
    if (dialog.current) dialog.current.scrollTop = 0
  }, [])

  return (
    <PhotoViewer.Provider value={show}>
      {children}
      <dialog
        ref={dialog}
        className={s.dialog}
        aria-labelledby="branch-photo-view"
        onClose={() => setPhoto(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close()
        }}
      >
        <header className={s.bar}>
          <h2 id="branch-photo-view">{photo?.label}</h2>
          <button type="button" autoFocus aria-label="ปิดภาพ" onClick={() => dialog.current?.close()}>×</button>
        </header>
        {photo && (
          <>
            {status === "loading" && <p className={s.status} role="status">กำลังโหลดภาพ…</p>}
            {status === "failed" && (
              <div className={s.status} role="alert">
                โหลดภาพไม่สำเร็จ
                <button type="button" onClick={() => {
                  setStatus("loading")
                  setAttempt((previous) => previous + 1)
                }}>ลองโหลดอีกครั้ง</button>
              </div>
            )}
            <img
              key={attempt}
              className={s.image}
              alt={photo.label}
              src={photo.src}
              hidden={status !== "ready"}
              onLoad={() => setStatus("ready")}
              onError={() => setStatus("failed")}
            />
          </>
        )}
      </dialog>
    </PhotoViewer.Provider>
  )
}

export function PhotoTrigger({
  src, label, className, children,
}: View & { className?: string; children: ReactNode }) {
  const show = useContext(PhotoViewer)
  return (
    <button type="button" aria-label={"ดู" + label} className={className} onClick={() => show({ src, label })}>
      {children}
    </button>
  )
}
