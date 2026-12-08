"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  mirrorChannelLabel, mirrorHeartbeatMs, mirrorSessionMs, mirrorViewerPath,
  type MirrorHostSignal, type MirrorPair, type MirrorView,
} from "@/lib/branch-32-mirror-types"
import { mirrorDescription, mirrorRequest, waitForMirror } from "./mirror-client"
import styles from "./checkout-mirror.module.css"

type Stage = "idle" | "loading" | "scan" | "approve" | "connecting" | "live" | "interrupted" | "error"
type Pairing = {
  controller: AbortController
  pair?: MirrorPair
  peer?: RTCPeerConnection
  channel?: RTCDataChannel
  heartbeat?: ReturnType<typeof setInterval>
  expires?: ReturnType<typeof setTimeout>
  frame?: number
  sequence: number
  connected: boolean
}

function clearPair(run: Pairing) {
  if (!run.pair) return
  const { id } = run.pair
  run.pair = undefined
  void mirrorRequest({ action: "close", id }, undefined, true).catch(() => {})
}

function stopRun(run: Pairing | null) {
  if (!run) return
  run.controller.abort()
  clearTimeout(run.expires)
  clearInterval(run.heartbeat)
  if (run.frame !== undefined) cancelAnimationFrame(run.frame)
  if (run.channel?.readyState === "open") {
    try { run.channel.send("end") } catch { /* The viewer also checks connection liveness. */ }
  }
  run.channel?.close()
  run.peer?.close()
  clearPair(run)
}

export default function CheckoutMirrorHost({ open, view }: { open: boolean; view: MirrorView }) {
  const runRef = useRef<Pairing | null>(null)
  const currentView = useRef(view)
  const [stage, setStage] = useState<Stage>("idle")
  const [panel, setPanel] = useState(false)
  const [qr, setQr] = useState("")
  const [error, setError] = useState("")

  useLayoutEffect(() => {
    currentView.current = view
    const run = runRef.current
    if (!run || run.channel?.readyState !== "open" || run.frame !== undefined) return
    run.frame = requestAnimationFrame(() => {
      run.frame = undefined
      sendView(run)
    })
  }, [view])

  useEffect(() => {
    if (!open) {
      setPanel(false)
      setStage("idle")
      setQr("")
    }
    function cleanup() {
      stopRun(runRef.current)
      runRef.current = null
    }
    function restorePage(event: PageTransitionEvent) {
      if (event.persisted && !runRef.current) {
        setStage("idle")
        setQr("")
        setPanel(false)
      }
    }
    window.addEventListener("pagehide", cleanup)
    window.addEventListener("pageshow", restorePage)
    return () => {
      window.removeEventListener("pagehide", cleanup)
      window.removeEventListener("pageshow", restorePage)
      cleanup()
    }
  }, [open])

  function sendView(run: Pairing) {
    const channel = run.channel
    if (channel?.readyState !== "open" || channel.bufferedAmount > 32_768) return
    try {
      channel.send(JSON.stringify({ version: 1, sequence: ++run.sequence, payload: currentView.current }))
    } catch (issue) { fail(run, issue) }
  }

  function fail(run: Pairing, issue: unknown) {
    if (runRef.current !== run) return
    runRef.current = null
    stopRun(run)
    setQr("")
    setError(issue instanceof Error ? issue.message : "เชื่อมจอไม่สำเร็จ")
    setStage("error")
    setPanel(true)
  }

  async function start() {
    stopRun(runRef.current)
    const run: Pairing = { controller: new AbortController(), sequence: 0, connected: false }
    runRef.current = run
    setPanel(true)
    setQr("")
    setStage("loading")
    try {
      if (typeof RTCPeerConnection === "undefined") throw new Error("เบราว์เซอร์นี้ยังเปิดจอนอกไม่ได้")
      const signal = run.controller.signal
      const pair = await mirrorRequest<MirrorPair>({ action: "create" }, signal)
      run.pair = pair
      if (runRef.current !== run) { clearPair(run); return }
      run.expires = setTimeout(() => fail(run, new Error("QR หมดอายุ กดสร้าง QR ใหม่")), mirrorSessionMs)
      const { default: qrcode } = await import("qrcode-generator")
      if (runRef.current !== run) return
      const link = new URL(mirrorViewerPath, window.location.origin)
      link.hash = pair.id + "." + pair.code
      const image = qrcode(0, "M")
      image.addData(link.href)
      image.make()
      setQr(image.createDataURL(5, 20))
      setStage("scan")
      await waitForMirror<MirrorHostSignal>({ action: "host", id: pair.id }, (event) => event.claimed, signal)
      if (runRef.current === run) setStage("approve")
    } catch (issue) { fail(run, issue) }
  }

  async function approve() {
    const run = runRef.current
    const pair = run?.pair
    if (!run || !pair || run.peer) return
    setStage("connecting")
    clearTimeout(run.expires)
    run.expires = setTimeout(() => fail(run, new Error("เชื่อมจอไม่ได้ ตรวจว่าอุปกรณ์ใช้ Wi‑Fi เดียวกัน")), 20_000)
    try {
      const signal = run.controller.signal
      const peer = new RTCPeerConnection({ iceServers: [] })
      run.peer = peer
      const channel = peer.createDataChannel(mirrorChannelLabel)
      run.channel = channel
      channel.bufferedAmountLowThreshold = 8_192
      channel.onbufferedamountlow = () => sendView(run)
      channel.onopen = () => {
        if (runRef.current !== run) return
        run.connected = true
        clearTimeout(run.expires)
        clearPair(run)
        sendView(run)
        run.heartbeat = setInterval(() => sendView(run), mirrorHeartbeatMs)
        setStage("live")
        setQr("")
        setPanel(false)
      }
      channel.onclose = () => fail(run, new Error("จอปลายทางตัดการเชื่อมต่อ"))
      peer.onconnectionstatechange = () => {
        if (runRef.current !== run) return
        if (peer.connectionState === "failed") {
          fail(run, new Error("เชื่อมจอไม่ได้ ตรวจว่าอุปกรณ์ใช้ Wi‑Fi เดียวกัน"))
        } else if (run.connected && peer.connectionState === "disconnected") {
          setStage("interrupted")
        } else if (run.connected && peer.connectionState === "connected") {
          setStage("live")
          sendView(run)
        }
      }
      const sdp = await mirrorDescription(peer, "offer", signal)
      await mirrorRequest({ action: "offer", id: pair.id, sdp }, signal)
      const reply = await waitForMirror<MirrorHostSignal>({ action: "host", id: pair.id }, (event) => !!event.answer, signal)
      if (reply.answer) await peer.setRemoteDescription({ type: "answer", sdp: reply.answer })
    } catch (issue) { fail(run, issue) }
  }

  function stop() {
    const run = runRef.current
    runRef.current = null
    stopRun(run)
    setStage("idle")
    setQr("")
    setPanel(false)
  }

  const connected = stage === "live" || stage === "interrupted"

  return (
    <div className={styles.host}>
      <button type="button" className={styles.hostToggle} data-connected={connected}
        aria-expanded={panel} aria-controls="checkout-mirror-pairing"
        onClick={() => stage === "idle" ? void start() : setPanel(!panel)}>
        {connected ? "จอนอก" : "เพิ่มจอ"}
      </button>
      {panel && <section id="checkout-mirror-pairing" className={styles.pairing} aria-label="เชื่อมจอนอก">
        <h3>เชื่อมจอนอก</h3>
        {qr && (stage === "scan" || stage === "approve") && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr} className={styles.qr} width={224} height={224} alt="QR สำหรับเปิดจอเครื่องคิดเงิน" />
        )}
        <p role="status">
          {stage === "loading" && "กำลังสร้าง QR"}
          {stage === "scan" && "ใช้กล้อง iPad หรือ Android สแกนในวง Wi‑Fi เดียวกัน"}
          {stage === "approve" && "มีอุปกรณ์ขอแสดงเครื่องคิดเงิน"}
          {stage === "connecting" && "กำลังเชื่อมต่อจอ"}
          {stage === "live" && "กำลังแสดงเครื่องคิดเงินบนจอนอก"}
          {stage === "interrupted" && "กำลังรอจอกลับมาเชื่อมต่อ"}
          {stage === "error" && error}
        </p>
        <div className={styles.pairActions}>
          {stage === "approve" && <button type="button" className={styles.primary} onClick={approve}>อนุญาตจอนี้</button>}
          {stage === "error" && <button type="button" className={styles.primary} onClick={start}>สร้าง QR ใหม่</button>}
          <button type="button" onClick={stop}>{connected ? "หยุดส่งจอ" : "ปิด"}</button>
        </div>
      </section>}
    </div>
  )
}
