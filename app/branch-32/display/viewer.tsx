"use client"

import { useEffect, useRef, useState, type CSSProperties } from "react"
import {
  isMirrorId, isMirrorSecret, mirrorChannelLabel, mirrorHeartbeatMs, mirrorSessionMs, mirrorStaleMs, readMirrorFrame,
  type MirrorViewerSignal, type MirrorView,
} from "@/lib/branch-32-mirror-types"
import { MirrorRequestError, mirrorDescription, mirrorRequest, waitForMirror } from "../mirror-client"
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

const pairingKey = "branch32.display:pairing"
const modeKey = "branch32.display:large"
type Credentials = { id: string; viewer: string; code?: string }

export default function CheckoutDisplayViewer() {
  const screen = useRef<HTMLElement>(null)
  const credentials = useRef<Credentials>(null)
  const [status, setStatus] = useState<keyof typeof statusText>("start")
  const [error, setError] = useState("")
  const [full, setFull] = useState(false)
  const [fullMessage, setFullMessage] = useState("")
  const [large, setLarge] = useState(false)
  const [view, setView] = useState<Extract<MirrorView, { view: "checkout" }> | null>(null)

  useEffect(() => {
    try { setLarge(localStorage.getItem(modeKey) === "1") } catch { /* Storage is optional. */ }
    if (!credentials.current) {
      const [id, code, extra] = window.location.hash.slice(1).split(".")
      if (window.location.hash) window.history.replaceState(window.history.state, "", window.location.pathname)
      if (extra === undefined && isMirrorId(id) && isMirrorSecret(code)) {
        const viewer = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) => byte.toString(16).padStart(2, "0")).join("")
        credentials.current = { id, code, viewer }
      } else {
        try {
          const saved = JSON.parse(localStorage.getItem(pairingKey) ?? "null")
          if (isMirrorId(saved?.id) && isMirrorSecret(saved?.viewer)) credentials.current = { id: saved.id, viewer: saved.viewer }
        } catch { /* The viewer can still open a new QR. */ }
      }
    }
    const link = credentials.current
    if (!link) return
    if (typeof RTCPeerConnection === "undefined") {
      setError("เบราว์เซอร์นี้ยังเปิดจอเครื่องคิดเงินไม่ได้")
      return
    }
    const { id, viewer } = link
    let dispose: (() => void) | undefined
    let retry: ReturnType<typeof setTimeout> | undefined
    let activeChannel: RTCDataChannel | undefined
    let left = false
    let revoked = false

    function leavePage() {
      left = true
      clearTimeout(retry)
      if (activeChannel?.readyState === "open") {
        try { activeChannel.send("reconnect") } catch { /* The host also checks liveness. */ }
      }
      dispose?.()
    }
    function restorePage(event: PageTransitionEvent) {
      if (!event.persisted || revoked) return
      left = false
      setView(null)
      if (link?.code) setStatus("start")
      else void connect()
    }
    function resetVisibleView() {
      if (document.hidden) setView(null)
    }

    async function connect() {
      if (!link || left) return
      const { code } = link
      // Keep a controller per attempt so a late event from an old peer cannot update the display.
      const controller = new AbortController()
      let peer: RTCPeerConnection | undefined
      let lastSeen = 0
      let lastReply = 0
      let sequence = 0
      let connectionTimer: ReturnType<typeof setTimeout> | undefined
      const pairingTimer = code ? setTimeout(() => finish(new Error("QR หมดอายุแล้ว สแกน QR ใหม่จากเครื่องคิดเงิน")), mirrorSessionMs) : undefined
      const watchdog = setInterval(() => {
        const elapsed = lastSeen && performance.now() - lastSeen
        if (elapsed > mirrorStaleMs) {
          setView(null)
          setStatus("interrupted")
        }
        if (elapsed > 6_000) finish()
      }, 500)

      const cleanup = () => {
        controller.abort()
        clearTimeout(pairingTimer)
        clearTimeout(connectionTimer)
        clearInterval(watchdog)
        activeChannel?.close()
        activeChannel = undefined
        peer?.close()
      }
      dispose = cleanup

      function finish(issue?: unknown) {
        if (controller.signal.aborted) return
        cleanup()
        setView(null)
        if (link?.code) {
          if (issue instanceof Error) setError(issue.message)
          setStatus("ended")
        } else if (issue instanceof MirrorRequestError && [403, 404].includes(issue.status)) {
          revoked = true
          try {
            const saved = JSON.parse(localStorage.getItem(pairingKey) ?? "null")
            if (saved?.id === id) localStorage.removeItem(pairingKey)
          } catch { /* Storage is optional. */ }
          setError(issue.message)
          setStatus("start")
        } else {
          setStatus("interrupted")
          retry = setTimeout(() => void connect(), lastSeen ? 900 : 4_000)
        }
      }

      setStatus(code ? "waiting" : "interrupted")
      try {
        const signal = controller.signal
        if (code) await mirrorRequest({ action: "claim", id, code, viewer }, signal)
        const offer = await waitForMirror<MirrorViewerSignal>(
          { action: "viewer", id, viewer, remembered: !code }, (data) => !!data.offer, signal, code ? 3_000 : 8_000,
        )
        if (!offer.offer || !offer.round) return
        setStatus("connecting")
        connectionTimer = setTimeout(() => finish(new Error("เชื่อมจอไม่ได้ ตรวจว่าใช้ Wi‑Fi เดียวกัน")), 18_000)
        const connection = new RTCPeerConnection({ iceServers: [] })
        peer = connection
        connection.ondatachannel = (event) => {
          if (signal.aborted || event.channel.label !== mirrorChannelLabel || activeChannel) {
            event.channel.close()
            return
          }
          const channel = activeChannel = event.channel
          channel.onclose = () => finish()
          channel.onmessage = (message) => {
            if (signal.aborted) return
            if (message.data === "end") { finish(); return }
            if (message.data === "remembered") {
              delete link.code
              try { localStorage.setItem(pairingKey, JSON.stringify({ id, viewer })) }
              catch { setError("จอเชื่อมแล้ว แต่เบราว์เซอร์จำจอนี้ไม่ได้") }
              return
            }
            const frame = readMirrorFrame(message.data)
            if (!frame || frame.sequence <= sequence) return
            sequence = frame.sequence
            lastSeen = performance.now()
            if (!lastReply || lastSeen - lastReply >= mirrorHeartbeatMs) {
              lastReply = lastSeen
              if (channel.readyState === "open") {
                try { channel.send("alive") } catch { finish(); return }
              }
            }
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
          if (connection.connectionState === "failed") finish(new Error("จอหลุดจากเครื่องคิดเงิน ให้สแกน QR ใหม่"))
        }
        await connection.setRemoteDescription({ type: "offer", sdp: offer.offer })
        const answer = await mirrorDescription(connection, "answer", signal)
        try {
          await mirrorRequest({ action: "answer", id, viewer, round: offer.round, sdp: answer }, signal)
        } catch (issue) {
          // The host may refresh after this viewer read the offer.
          if (!code && issue instanceof MirrorRequestError && issue.status === 404) finish()
          else throw issue
        }
      } catch (issue) {
        finish(issue)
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
      leavePage()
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

  function toggleLarge() {
    const next = !large
    setLarge(next)
    try { localStorage.setItem(modeKey, next ? "1" : "0") } catch { /* The mode still works for this visit. */ }
  }

  return (
    <main ref={screen} className={styles.viewer}>
      <header className={styles.viewerHeader}>
        <h1>คิดเงิน</h1>
        <p role="status" data-live={status === "live"}>{error || statusText[status]}</p>
        <div className={styles.viewerControls}>
          <button type="button" className={styles.viewerMode} aria-pressed={large} onClick={toggleLarge}>ตัวเลขใหญ่</button>
          <button type="button" className={styles.viewerFullscreen} aria-pressed={full}
            aria-label={full ? "ออกจากเต็มจอ" : "ขยายเต็มจอ"} onClick={toggleFullscreen}>
            <span aria-hidden="true" />
          </button>
        </div>
      </header>
      {fullMessage && <p className={styles.viewerFullMessage} role="status">{fullMessage}</p>}
      {view && large && (
        <div className={`${styles.viewerGrid} ${styles.customerGrid}`}>
          <section className={styles.customerCard} aria-labelledby="mirror-received">
            <h2 id="mirror-received">รับเงินมา</h2>
            <p style={{ "--digits": view.received?.length ?? 1 } as CSSProperties}>
              {view.received === null ? "–" : <><span>฿</span>{view.received}</>}
            </p>
          </section>
          <section className={styles.customerCard} aria-labelledby="mirror-change" data-change data-short={view.shortfall !== null}>
            <h2 id="mirror-change">{view.shortfall !== null ? "ขาดอีก" : "เงินทอน"}</h2>
            <p style={{ "--digits": (view.shortfall ?? view.change)?.length ?? 1 } as CSSProperties}>
              {view.shortfall === null && view.change === null ? "–" : <><span>฿</span>{view.shortfall ?? view.change}</>}
            </p>
          </section>
        </div>
      )}
      {view && !large && (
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
