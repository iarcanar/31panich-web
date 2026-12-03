"use client"

import { useEffect, useRef, useState } from "react"
import TrayIcon, { type DeskPane } from "./tray-icon"
import s from "./mobile-tray.module.css"

type Theme = "dark" | "light"
type FontSize = "small" | "normal" | "large"
const labels: Record<DeskPane, string> = {
  opening: "เช็กลิสต์",
  receipts: "โต๊ะรับบิล",
  notes: "โน้ต",
}
const preferenceKey = "branch32.appearance"

export function useDeskAppearance() {
  const [theme, setTheme] = useState<Theme>("dark")
  const [font, setFont] = useState<FontSize>("normal")
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(preferenceKey) || "{}")
      if (saved.theme === "light" || saved.theme === "dark")
        setTheme(saved.theme)
      if (["small", "normal", "large"].includes(saved.font)) setFont(saved.font)
    } catch {
      /* Unavailable storage leaves the default appearance active. */
    }
  }, [])
  function change(nextTheme: Theme, nextFont: FontSize) {
    setTheme(nextTheme)
    setFont(nextFont)
    try {
      localStorage.setItem(
        preferenceKey,
        JSON.stringify({ theme: nextTheme, font: nextFont }),
      )
    } catch {
      /* Preferences still apply to this session. */
    }
  }
  return { theme, font, change }
}

export default function MobileTray({
  pane,
  onPane,
  appearance,
}: {
  pane: DeskPane
  onPane: (p: DeskPane) => void
  appearance: ReturnType<typeof useDeskAppearance>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const mobile = window.matchMedia("(max-width:759px)")
    const close = () => {
      if (!mobile.matches) dialog.current?.close()
    }
    mobile.addEventListener("change", close)
    return () => mobile.removeEventListener("change", close)
  }, [])
  return (
    <>
      <nav className={s.tray} aria-label="เมนูโต๊ะทำงาน">
        {(Object.keys(labels) as DeskPane[]).map((key) => (
          <button
            type="button"
            key={key}
            aria-current={pane === key ? "page" : undefined}
            aria-controls={"desk-pane-" + key}
            onClick={() => {
              onPane(key)
              window.scrollTo({ top: 0, behavior: "instant" })
            }}
          >
            <TrayIcon pane={key} />
            <span>{labels[key]}</span>
          </button>
        ))}
        <button
          className={s.more}
          type="button"
          aria-label="ตั้งค่าการแสดงผล"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          <span aria-hidden="true">⋮</span>
        </button>
      </nav>
      <dialog
        ref={dialog}
        className={s.settings}
        aria-labelledby="desk-settings-title"
      >
        <header>
          <h2 id="desk-settings-title">ตั้งค่าการแสดงผล</h2>
          <button
            type="button"
            aria-label="ปิดการตั้งค่า"
            onClick={() => dialog.current?.close()}
          >
            ×
          </button>
        </header>
        <fieldset>
          <legend>ขนาดตัวอักษร</legend>
          <div>
            {(
              [
                ["small", "เล็ก"],
                ["normal", "ปกติ"],
                ["large", "ใหญ่"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="radio"
                  name="desk-font"
                  checked={appearance.font === key}
                  onChange={() => appearance.change(appearance.theme, key)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>ธีม</legend>
          <div>
            {(
              [
                ["dark", "โทนเข้ม"],
                ["light", "เบจ–เหลือง"],
              ] as const
            ).map(([key, label]) => (
              <label key={key}>
                <input
                  type="radio"
                  name="desk-theme"
                  checked={appearance.theme === key}
                  onChange={() => appearance.change(key, appearance.font)}
                />
                <span>
                  <i data-theme={key} />
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </dialog>
    </>
  )
}
