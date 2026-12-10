"use client"

import Image from "next/image"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import {
  isMirrorId, isMirrorSecret, mirrorChannelLabel, mirrorFramesLabel, mirrorHeartbeatMs, mirrorSessionMs, mirrorStaleMs, readMirrorFrame,
  type MirrorViewerSignal, type MirrorView,
} from "@/lib/branch-32-mirror-types"
import { MirrorRequestError, mirrorDescription, mirrorRequest, waitForMirror } from "../mirror-client"
import styles from "../checkout-mirror.module.css"
import brandMark from "../brand-mark.webp"
import paymentQr from "./payment-qr.webp"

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
type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => void | Promise<void>
}
type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => void | Promise<void> }

function getFullscreenElement(doc: FullscreenDocument) {
  return doc.fullscreenElement ?? doc.webkitFullscreenElement
}

function moneyDigits(amount: string | null | undefined) {
  return { "--digits": amount?.length ?? 1 } as CSSProperties
}

export default function CheckoutDisplayViewer() {
  const screen = useRef<HTMLElement>(null)
  const credentials = useRef<Credentials>(null)
  const [status, setStatus] = useState<keyof typeof statusText>("start")
  const [error, setError] = useState("")
  const [full, setFull] = useState(false)
  const [fullMessage, setFullMessage] = useState("")
  const [wakeMessage, setWakeMessage] = useState("")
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
    let refresh: (() => void) | undefined
    let conceal: (() => void) | undefined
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
    function wake() {
      if (left || revoked || document.hidden) return
      if (refresh) refresh()
      else if (retry !== undefined) {
        clearTimeout(retry)
        retry = undefined
        void connect()
      }
    }
    function visibilityChanged() {
      if (document.hidden) conceal?.()
      else wake()
    }

    async function connect() {
      if (!link || left) return
      const { code } = link
      // Keep a controller per attempt so a late event from an old peer cannot update the display.
      const controller = new AbortController()
      let peer: RTCPeerConnection | undefined
      let frames: RTCDataChannel | undefined
      let lastSeen = 0
      let lastReply = 0
      let sequence = 0
      let shown = 0
      let graceUntil = 0
      let lastCheck = performance.now()
      let connectionTimer: ReturnType<typeof setTimeout> | undefined
      const pairingTimer = code ? setTimeout(() => finish(new Error("QR หมดอายุแล้ว สแกน QR ใหม่จากเครื่องคิดเงิน")), mirrorSessionMs) : undefined
      const watchdog = setInterval(() => {
        const now = performance.now()
        const elapsed = lastSeen && now - lastSeen
        if (elapsed > mirrorStaleMs && shown !== 0) {
          hide()
          setStatus("interrupted")
        }
        // The timer can resume before a visibility event after the device wakes.
        if (elapsed > 6_000 && now - lastCheck > mirrorStaleMs && activeChannel?.readyState === "open") refresh?.()
        lastCheck = now
        if (elapsed > 6_000 && now >= graceUntil) finish()
      }, 500)

      function hide() {
        shown = 0
        setView(null)
      }

      function sendControl(data: string) {
        if (activeChannel?.readyState !== "open") return
        try { activeChannel.send(data) } catch { finish() }
      }

      const cleanup = () => {
        controller.abort()
        clearTimeout(pairingTimer)
        clearTimeout(connectionTimer)
        clearInterval(watchdog)
        refresh = undefined
        conceal = undefined
        frames?.close()
        activeChannel?.close()
        activeChannel = undefined
        peer?.close()
      }
      dispose = cleanup
      conceal = hide
      refresh = () => {
        if (activeChannel?.readyState === "open") {
          graceUntil = performance.now() + 2_000
          sendControl("latest")
        } else if (!peer && !code) {
          cleanup()
          void connect()
        }
      }

      function finish(issue?: unknown) {
        if (controller.signal.aborted) return
        cleanup()
        hide()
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
          retry = setTimeout(() => { retry = undefined; void connect() }, lastSeen ? 300 : 3_000)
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

        function receive(message: MessageEvent) {
          if (signal.aborted) return
          const frame = readMirrorFrame(message.data)
          if (!frame || frame.sequence < sequence) return
          sequence = frame.sequence
          lastSeen = performance.now()
          if (!lastReply || lastSeen - lastReply >= mirrorHeartbeatMs * 0.8) {
            lastReply = lastSeen
            sendControl("alive")
            if (signal.aborted) return
          }
          clearTimeout(connectionTimer)
          clearTimeout(pairingTimer)
          if (document.hidden || shown === sequence) return
          shown = sequence
          if (frame.payload.view === "paused") {
            setView(null)
            setStatus("paused")
          } else {
            setView(frame.payload)
            setStatus("live")
          }
        }

        function enableFast() {
          if (frames?.readyState === "open") sendControl("fast")
        }

        connection.ondatachannel = (event) => {
          if (!signal.aborted && event.channel.label === mirrorFramesLabel && !frames) {
            frames = event.channel
            frames.onmessage = receive
            frames.onopen = enableFast
            enableFast()
            return
          }
          if (signal.aborted || event.channel.label !== mirrorChannelLabel || activeChannel) {
            event.channel.close()
            return
          }
          const channel = activeChannel = event.channel
          channel.onopen = enableFast
          enableFast()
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
            receive(message)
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

    document.addEventListener("visibilitychange", visibilityChanged)
    window.addEventListener("online", wake)
    window.addEventListener("pagehide", leavePage)
    window.addEventListener("pageshow", restorePage)
    void connect()
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged)
      window.removeEventListener("online", wake)
      window.removeEventListener("pagehide", leavePage)
      window.removeEventListener("pageshow", restorePage)
      leavePage()
    }
  }, [])

  useEffect(() => {
    function sync() { setFull(!!screen.current && getFullscreenElement(document) === screen.current) }
    document.addEventListener("fullscreenchange", sync)
    document.addEventListener("webkitfullscreenchange", sync)
    return () => {
      document.removeEventListener("fullscreenchange", sync)
      document.removeEventListener("webkitfullscreenchange", sync)
    }
  }, [])

  useEffect(() => {
    if (!full) return
    const wakeLock = navigator.wakeLock
    if (!wakeLock) {
      setWakeMessage("เบราว์เซอร์นี้เปิดจอค้างอัตโนมัติไม่ได้")
      return
    }

    let lock: WakeLockSentinel | null = null
    let pending = false
    let active = true
    let away = false
    const unavailable = "อุปกรณ์ไม่อนุญาตให้เปิดจอค้าง"

    function canAcquire() {
      return active && !away && !document.hidden && !!screen.current && getFullscreenElement(document) === screen.current
    }

    function release() {
      const current = lock
      lock = null
      if (current && !current.released) void current.release().catch(() => {})
    }

    async function acquire() {
      if (!canAcquire() || pending || (lock && !lock.released)) return
      pending = true
      try {
        const next = await wakeLock.request("screen")
        if (!canAcquire()) {
          await next.release()
          return
        }
        lock = next
        setWakeMessage(next.released ? unavailable : "")
        next.addEventListener("release", () => {
          if (lock === next && canAcquire()) setWakeMessage(unavailable)
        }, { once: true })
      } catch {
        if (canAcquire()) setWakeMessage(unavailable)
      } finally {
        pending = false
      }
    }

    function visibilityChanged() {
      if (canAcquire()) void acquire()
      else release()
    }
    function leave() { away = true; release() }
    function restore() { away = false; visibilityChanged() }

    document.addEventListener("visibilitychange", visibilityChanged)
    window.addEventListener("pagehide", leave)
    window.addEventListener("pageshow", restore)
    void acquire()
    return () => {
      active = false
      document.removeEventListener("visibilitychange", visibilityChanged)
      window.removeEventListener("pagehide", leave)
      window.removeEventListener("pageshow", restore)
      release()
    }
  }, [full])

  async function toggleFullscreen() {
    const element: FullscreenElement | null = screen.current
    if (!element) return
    const doc: FullscreenDocument = document
    const leaving = getFullscreenElement(doc) === element
    setFullMessage("")
    if (!leaving) setWakeMessage("")
    try {
      if (leaving && doc.fullscreenElement === element && doc.exitFullscreen) await doc.exitFullscreen()
      else if (leaving && doc.webkitExitFullscreen) await doc.webkitExitFullscreen()
      else if (!leaving && element.requestFullscreen) await element.requestFullscreen()
      else if (!leaving && element.webkitRequestFullscreen) await element.webkitRequestFullscreen()
      else setFullMessage("เบราว์เซอร์นี้ยังเปิดโหมดเต็มจอไม่ได้")
    } catch {
      setFullMessage(leaving ? "ออกจากเต็มจอไม่ได้ในเบราว์เซอร์นี้" : "เปิดโหมดเต็มจอไม่ได้ในเบราว์เซอร์นี้")
    }
  }

  function toggleLarge() {
    const next = !large
    setLarge(next)
    try { localStorage.setItem(modeKey, next ? "1" : "0") } catch { /* The mode still works for this visit. */ }
  }

  const paymentTotal = view?.closed && view.paymentReady ? view.amountDue : null
  const working = view && !view.closed && (view.expression || view.current !== "0" || view.error)
  const firstRow = view ? view.rowCount - view.rows.length + 1 : 1
  const total = view?.amountDue ?? view?.subtotal
  const [whole, fraction = ""] = view?.received?.split(".") ?? []
  const received = whole === undefined ? null : `${whole || "0"}.${fraction.padEnd(2, "0")}`
  const difference = view?.shortfall ?? view?.change
  const fullscreenLabel = full ? "ออกจากเต็มจอ" : "ขยายเต็มจอ"
  const fullscreenNotice = fullMessage || (full ? wakeMessage : "")

  return (
    <main ref={screen} className={styles.viewer} data-fullscreen={full} data-closed={!!view?.closed}>
      <header className={styles.viewerHeader}>
        <div className={styles.viewerIdentity}>
          <Image src={brandMark} alt="ร้านสามสอง" width={32} height={32} unoptimized />
          <h1>ยอดเงิน</h1>
        </div>
        <p role="status" data-live={status === "live"}>{error || statusText[status]}</p>
        <div className={styles.viewerControls}>
          <button type="button" className={styles.viewerMode} aria-pressed={large} onClick={toggleLarge}>ตัวเลขใหญ่</button>
          <button type="button" className={styles.viewerFullscreen} aria-pressed={full}
            aria-label={fullscreenLabel} title={fullscreenLabel} onClick={toggleFullscreen}>
            <span aria-hidden="true" />
          </button>
        </div>
      </header>
      {fullscreenNotice && <p className={styles.viewerFullMessage} role="status">{fullscreenNotice}</p>}
      {view && (
        <div className={styles.viewerGrid} data-large={large}>
          <section className={styles.billTotal} aria-labelledby="mirror-total">
            {paymentTotal && <div className={styles.totalPayment}>
              <div className={styles.totalCode}>
                <Image src={paymentQr} alt="QR รับเงินร้านสามสอง" unoptimized loading="eager" />
              </div>
              <small>สแกนจ่าย · กรอกยอดบิลในแอปธนาคาร</small>
            </div>}
            <h2 id="mirror-total">ยอดรวมบิลนี้</h2>
            <p style={moneyDigits(total)}><span>฿</span>{total}</p>
          </section>
          <section className={styles.cashCalculation} aria-label="วิธีคิดเงินทอน">
            <dl>
              <div><dt>รับเงินมา</dt><dd style={moneyDigits(received)}>{received ?? "–"}</dd></div>
              <div className={styles.cashMinus}>
                <dt>ยอดบิล</dt>
                <dd style={moneyDigits(view.amountDue)}>{view.amountDue === null ? "–" : <><span>−</span> {view.amountDue}</>}</dd>
              </div>
              <div className={styles.cashResult} data-short={view.shortfall !== null} data-empty={view.shortfall === null && view.change === null}>
                <dt>{view.shortfall !== null ? "ขาดอีก" : "เงินทอน"}</dt>
                <dd style={moneyDigits(difference)}><strong>{difference ?? "–"}</strong></dd>
              </div>
            </dl>
          </section>
          <section className={styles.paymentQr} aria-labelledby="mirror-items">
            <div className={styles.paymentHeading}>
              <h2 id="mirror-items">{view.closed ? "รายการในบิลนี้" : "รายการที่คิดเงิน"}</h2>
              {view.saving && <p role="status">กำลังปิดยอด</p>}
            </div>
            <div className={styles.paymentItems} data-closed={!!view.closed}>
              {working && <div className={styles.viewerWorking}>
                <span>{view.expression || "กำลังคิด"}</span><output data-error={view.error}>{view.current}</output>
              </div>}
              {view.rows.length > 0 && <ol className={styles.viewerRows} reversed start={firstRow + view.rows.length - 1}
                aria-label="รายการที่รวมแล้ว">
                {view.rows.map((row, index) => <li key={firstRow + index}>
                  <span>รายการที่ {firstRow + index}</span>
                  {view.rowFormulas?.[index] && <span className={styles.viewerFormula}>{view.rowFormulas[index]} =</span>}
                  <strong>{row}</strong>
                </li>).reverse()}
              </ol>}
              {!working && !view.closed && view.rowCount === 0 && <p className={styles.viewerMore}>ยังไม่มีรายการ</p>}
              {view.rowCount > view.rows.length && <p className={styles.viewerMore}>รวม {view.rowCount} รายการ</p>}
            </div>
          </section>
        </div>
      )}
    </main>
  )
}
