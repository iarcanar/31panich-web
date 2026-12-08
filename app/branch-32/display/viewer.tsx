"use client"

import { useEffect, useRef, useState } from "react"
import {
  isMirrorId, isMirrorSecret, mirrorChannelLabel, mirrorSessionMs, mirrorStaleMs, readMirrorFrame,
  type MirrorViewerSignal, type MirrorView,
} from "@/lib/branch-32-mirror-types"
import { mirrorDescription, mirrorRequest, waitForMirror } from "../mirror-client"
import styles from "../checkout-mirror.module.css"

const statusText = {
  start: "สแกน QR จากหน้าเครื่องคิดเงิน",
  waiting: "รอเครื่องคิดเงินอนุญาตจอนี้",
  connecting: "กำลังเชื่อมต่อผ่าน Wi‑Fi",
  live: "เชื่อมแล้ว",
  paused: "พักการแสดง",
  interrupted: "กำลังรอสัญญาณจากเครื่องคิดเงิน",
  ended: "จบการแสดงเครื่องคิดเงิน",
}

export default function CheckoutDisplayViewer() {
  const screen = useRef<HTMLElement>(null)
  const credentials = useRef<{ id: string; code: string; viewer: string }>(null)
  const [status, setStatus] = useState<keyof typeof statusText>("start")
  const [error, setError] = useState("")
  const [full, setFull] = useState(false)
  const [fullMessage, setFullMessage] = useState("")
  const [view, setView] = useState<Extract<MirrorView, { view: "checkout" }> | null>(null)

  useEffect(() => {
    if (!credentials.current) {
      const [id, code, extra] = window.location.hash.slice(1).split(".")
      if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname)
      if (extra !== undefined || !isMirrorId(id) || !isMirrorSecret(code)) return
      if (typeof RTCPeerConnection === "undefined") {
        setError("เบราว์เซอร์นี้ยังเปิดจอเครื่องคิดเงินไม่ได้")
        return
      }
      const viewer = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("")
      credentials.current = { id, code, viewer }
    }
    const { id, code, viewer } = credentials.current
    const controller = new AbortController()
    const { signal } = controller
    let peer: RTCPeerConnection | undefined
    let channel: RTCDataChannel | undefined
    let lastSeen = 0
    let sequence = 0
    let connectionTimer: ReturnType<typeof setTimeout> | undefined
    const pairingTimer = setTimeout(() => finish("QR หมดอายุแล้ว สแกน QR ใหม่จากเครื่องคิดเงิน"), mirrorSessionMs)
    const watchdog = setInterval(() => {
      if (lastSeen && performance.now() - lastSeen > mirrorStaleMs) {
        setView(null)
        setStatus("interrupted")
      }
    }, 500)

    function dispose() {
      controller.abort()
      clearTimeout(pairingTimer)
      clearTimeout(connectionTimer)
      clearInterval(watchdog)
      channel?.close()
      peer?.close()
    }
    function finish(message?: string) {
      if (signal.aborted) return
      dispose()
      setView(null)
      if (message) setError(message)
      setStatus("ended")
    }
    function resetVisibleView() {
      if (signal.aborted || !lastSeen) return
      setView(null)
      setStatus("interrupted")
    }
    function leavePage() { finish() }
    function restorePage(event: PageTransitionEvent) {
      if (event.persisted) { setView(null); setStatus("ended") }
    }

    async function connect() {
      setStatus("waiting")
      try {
        await mirrorRequest({ action: "claim", id, code, viewer }, signal)
        const offer = await waitForMirror<MirrorViewerSignal>(
          { action: "viewer", id, viewer }, (data) => !!data.offer, signal,
        )
        if (!offer.offer) return
        setStatus("connecting")
        connectionTimer = setTimeout(() => finish("เชื่อมจอไม่ได้ ตรวจว่าใช้ Wi‑Fi เดียวกัน แล้วสแกน QR ใหม่"), 18_000)
        const connection = new RTCPeerConnection({ iceServers: [] })
        peer = connection
        connection.ondatachannel = (event) => {
          if (event.channel.label !== mirrorChannelLabel || channel) {
            event.channel.close()
            return
          }
          channel = event.channel
          channel.onclose = () => finish()
          channel.onmessage = (message) => {
            if (signal.aborted) return
            if (message.data === "end") { finish(); return }
            const frame = readMirrorFrame(message.data)
            if (!frame || frame.sequence <= sequence) return
            sequence = frame.sequence
            lastSeen = performance.now()
            clearTimeout(connectionTimer)
            clearTimeout(pairingTimer)
            if (document.hidden) return
            if (frame.payload.view === "paused") {
              setView(null)
              setStatus("paused")
            } else {
              setView(frame.payload)
              setStatus("live")
            }
          }
        }
        connection.onconnectionstatechange = () => {
          if (connection.connectionState === "failed") finish("จอหลุดจากเครื่องคิดเงิน ให้สแกน QR ใหม่")
        }
        await connection.setRemoteDescription({ type: "offer", sdp: offer.offer })
        const answer = await mirrorDescription(connection, "answer", signal)
        await mirrorRequest({ action: "answer", id, viewer, sdp: answer }, signal)
      } catch (issue) {
        finish(issue instanceof Error ? issue.message : "เชื่อมจอไม่สำเร็จ")
      }
    }

    document.addEventListener("visibilitychange", resetVisibleView)
    window.addEventListener("pagehide", leavePage)
    window.addEventListener("pageshow", restorePage)
    void connect()
    return () => {
      document.removeEventListener("visibilitychange", resetVisibleView)
      window.removeEventListener("pagehide", leavePage)
      window.removeEventListener("pageshow", restorePage)
      dispose()
    }
  }, [])

  useEffect(() => {
    function sync() { setFull(!!screen.current && document.fullscreenElement === screen.current) }
    document.addEventListener("fullscreenchange", sync)
    return () => document.removeEventListener("fullscreenchange", sync)
  }, [])

  async function toggleFullscreen() {
    const element = screen.current
    if (!element) return
    setFullMessage("")
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen()
      else if (element.requestFullscreen) await element.requestFullscreen()
      else setFullMessage("เบราว์เซอร์นี้ยังเปิดโหมดเต็มจอไม่ได้")
    } catch {
      setFullMessage("เปิดโหมดเต็มจอไม่ได้ในเบราว์เซอร์นี้")
    }
  }

  return (
    <main ref={screen} className={styles.viewer}>
      <header className={styles.viewerHeader}>
        <h1>คิดเงิน</h1>
        <p role="status" data-live={status === "live"}>{error || statusText[status]}</p>
        <button type="button" className={styles.viewerFullscreen} aria-pressed={full}
          aria-label={full ? "ออกจากเต็มจอ" : "ขยายเต็มจอ"} onClick={toggleFullscreen}>
          <span aria-hidden="true" />
        </button>
      </header>
      {fullMessage && <p className={styles.viewerFullMessage} role="status">{fullMessage}</p>}
      {view && (
        <div className={styles.viewerGrid}>
          <section className={styles.viewerSummary} aria-label="ยอดสะสม">
            <h2>ยอดสะสม</h2>
            <p className={styles.viewerTotal}><span>฿</span> {view.subtotal}</p>
            {view.amountDue !== null && view.amountDue !== view.subtotal && (
              <p className={styles.viewerDue}>ยอดจ่าย <strong>฿{view.amountDue}</strong></p>
            )}
            {view.rows.length > 0 && <ol className={styles.viewerRows} aria-label="รายการที่รวมแล้ว">
              {view.rows.map((row, index) => <li key={index}><span>รายการที่ {index + 1}</span><strong>{row}</strong></li>)}
            </ol>}
            {view.rowCount > view.rows.length && <p className={styles.viewerMore}>รวม {view.rowCount} รายการ</p>}
          </section>
          <section className={styles.viewerPayment} aria-label="รายการปัจจุบันและเงินทอน">
            <p className={styles.viewerExpression}>{view.expression || "รายการปัจจุบัน"}</p>
            <output className={styles.viewerCurrent} data-error={view.error}>{view.current}</output>
            {view.received !== null && <p className={styles.viewerReceived}>รับ ฿{view.received}</p>}
            {(view.change !== null || view.shortfall !== null) && (
              <p className={styles.viewerChange} data-short={view.shortfall !== null}>
                <span>{view.shortfall !== null ? "ขาดอีก" : "เงินทอน"}</span>
                <strong>฿{view.shortfall ?? view.change}</strong>
              </p>
            )}
            {view.saving && <p className={styles.viewerMore}>กำลังปิดยอด</p>}
          </section>
        </div>
      )}
    </main>
  )
}
