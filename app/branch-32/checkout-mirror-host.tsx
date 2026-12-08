"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import {
  isMirrorId, mirrorChannelLabel, mirrorFramesLabel, mirrorHeartbeatMs, mirrorViewerPath,
  type MirrorHostSignal, type MirrorPair, type MirrorRound, type MirrorView,
} from "@/lib/branch-32-mirror-types"
import { MirrorRequestError, mirrorDescription, mirrorRequest, waitForMirror } from "./mirror-client"
import styles from "./checkout-mirror.module.css"

type Stage = "idle" | "loading" | "scan" | "approve" | "connecting" | "live" | "interrupted" | "error"
type Pairing = {
  controller: AbortController
  pair?: MirrorPair
  round?: MirrorRound
  peer?: RTCPeerConnection
  channel?: RTCDataChannel
  frames?: RTCDataChannel
  fast: boolean
  heartbeat?: ReturnType<typeof setInterval>
  expires?: ReturnType<typeof setTimeout>
  sequence: number
  snapshot?: string
  lastView?: MirrorView
  needsReliable?: boolean
  connected: boolean
  remembered: boolean
  lastReply: number
}

function stopRun(run: Pairing | null) {
  if (!run) return
  run.controller.abort()
  clearTimeout(run.expires)
  clearInterval(run.heartbeat)
  if (run.channel?.readyState === "open") {
    try { run.channel.send("end") } catch { /* The viewer also checks connection liveness. */ }
  }
  run.frames?.close()
  run.channel?.close()
  run.peer?.close()
  if (run.round) {
    const { id, round } = run.round
    void mirrorRequest({ action: "close", id, round }, undefined, true).catch(() => {})
  }
}

export default function CheckoutMirrorHost({ open, view, storageKey }: { open: boolean; view: MirrorView; storageKey: string }) {
  const runRef = useRef<Pairing | null>(null)
  const retry = useRef<ReturnType<typeof setTimeout>>(undefined)
  const savedRef = useRef<string | null>(null)
  const isOpen = useRef(open)
  const currentView = useRef(view)
  const [saved, setSaved] = useState<string | null>(null)
  const [stage, setStage] = useState<Stage>("idle")
  const [panel, setPanel] = useState(false)
  const [qr, setQr] = useState("")
  const [error, setError] = useState("")

  useLayoutEffect(() => {
    isOpen.current = open
    const previous = currentView.current
    currentView.current = view
    const run = runRef.current
    if (!run) return
    const reliable = view.view !== previous.view || (view.view === "checkout" && previous.view === "checkout" &&
      (view.closed !== previous.closed || view.paymentReady !== previous.paymentReady || view.saving !== previous.saving ||
       (view.paymentReady && view.amountDue !== previous.amountDue)))
    sendView(run, reliable)
  }, [open, view])

  useEffect(() => {
    try {
      const id = localStorage.getItem(storageKey)
      if (isMirrorId(id)) {
        savedRef.current = id
        setSaved(id)
      }
    } catch { /* The live display can still be paired when storage is unavailable. */ }
    function resume() {
      if (isOpen.current && savedRef.current && !runRef.current) void start(savedRef.current)
    }
    function cleanup() {
      clearTimeout(retry.current)
      const run = runRef.current
      runRef.current = null
      stopRun(run)
    }
    function restorePage(event: PageTransitionEvent) {
      if (!event.persisted) return
      setStage("idle")
      setQr("")
      setPanel(false)
      resume()
    }
    window.addEventListener("pagehide", cleanup)
    window.addEventListener("pageshow", restorePage)
    return () => {
      window.removeEventListener("pagehide", cleanup)
      window.removeEventListener("pageshow", restorePage)
      cleanup()
    }
  // The peer belongs to the page and stays open when only the calculator closes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey])

  useEffect(() => {
    if (!open) {
      setPanel(false)
      if (runRef.current && !runRef.current.remembered) stop()
    } else if (savedRef.current && !runRef.current) {
      void start(savedRef.current)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, storageKey])

  function sendView(run: Pairing, reliable = false, force = false) {
    if (runRef.current !== run || run.channel?.readyState !== "open") return
    const payload = currentView.current
    if (reliable) run.needsReliable = true
    const channel = run.fast && !run.needsReliable && run.frames?.readyState === "open" ? run.frames : run.channel
    if (channel?.readyState !== "open" || channel.bufferedAmount > 2_048) return
    const changed = payload !== run.lastView
    if (!changed && !force && !run.needsReliable) return
    const snapshot = !changed && run.fast && run.snapshot ? run.snapshot :
      JSON.stringify({ version: 1, sequence: ++run.sequence, payload })
    try {
      channel.send(snapshot)
      run.lastView = payload
      run.snapshot = snapshot
      run.needsReliable = false
    } catch (issue) {
      if (channel !== run.frames) fail(run, issue)
      else {
        run.fast = false
        sendView(run, true, true)
      }
    }
  }

  function fail(run: Pairing, issue: unknown) {
    if (runRef.current !== run) return
    runRef.current = null
    stopRun(run)
    setQr("")
    if (run.remembered && savedRef.current) {
      if (issue instanceof MirrorRequestError && [401, 403, 404].includes(issue.status) && !run.round) {
        if (issue.status === 404) {
          savedRef.current = null
          setSaved(null)
          try { localStorage.removeItem(storageKey) } catch { /* Storage is optional. */ }
        }
      } else {
        setStage("interrupted")
        retry.current = setTimeout(() => {
          if (isOpen.current && savedRef.current && !runRef.current) void start(savedRef.current)
        }, run.connected ? 700 : 8_000)
        return
      }
    }
    setError(issue instanceof Error ? issue.message : "เชื่อมจอไม่สำเร็จ")
    setStage("error")
    if (isOpen.current) setPanel(true)
  }

  async function start(id?: string) {
    clearTimeout(retry.current)
    stopRun(runRef.current)
    const run: Pairing = {
      controller: new AbortController(), sequence: 0, connected: false, remembered: !!id, lastReply: 0, fast: false,
    }
    runRef.current = run
    if (!id) setPanel(true)
    setQr("")
    setError("")
    setStage(id ? "connecting" : "loading")
    try {
      if (typeof RTCPeerConnection === "undefined") throw new Error("เบราว์เซอร์นี้ยังเปิดจอนอกไม่ได้")
      const signal = run.controller.signal
      if (id) {
        run.round = await mirrorRequest<MirrorRound>({ action: "resume", id }, signal)
        if (runRef.current === run) await connect(run)
        return
      }
      const pair = await mirrorRequest<MirrorPair>({ action: "create" }, signal)
      run.round = run.pair = pair
      if (runRef.current !== run) { stopRun(run); return }
      run.expires = setTimeout(() => fail(run, new Error("QR หมดอายุ กดสร้าง QR ใหม่")), Math.max(0, pair.expiresAt - Date.now()))
      const { default: qrcode } = await import("qrcode-generator")
      if (runRef.current !== run) return
      const link = new URL(mirrorViewerPath, window.location.origin)
      link.hash = pair.id + "." + pair.code
      const image = qrcode(0, "M")
      image.addData(link.href)
      image.make()
      setQr(image.createDataURL(5, 20))
      setStage("scan")
      await waitForMirror<MirrorHostSignal>(
        { action: "host", id: pair.id, round: pair.round }, (event) => event.claimed, signal,
      )
      if (runRef.current === run) setStage("approve")
    } catch (issue) { fail(run, issue) }
  }

  async function connect(run: Pairing) {
    if (!run.round || run.peer) return
    const { id, round, expiresAt } = run.round
    setStage("connecting")
    clearTimeout(run.expires)
    run.expires = setTimeout(() => fail(run, new Error("เชื่อมจอไม่ได้ ตรวจว่าอุปกรณ์ใช้ Wi‑Fi เดียวกัน")),
      Math.min(run.remembered ? Infinity : 20_000, Math.max(0, expiresAt - Date.now())))
    try {
      const signal = run.controller.signal
      const peer = new RTCPeerConnection({ iceServers: [] })
      run.peer = peer
      const channel = peer.createDataChannel(mirrorChannelLabel)
      run.channel = channel
      channel.bufferedAmountLowThreshold = 2_048
      channel.onbufferedamountlow = () => sendView(run)
      const frames = peer.createDataChannel(mirrorFramesLabel, { ordered: false, maxRetransmits: 0 })
      run.frames = frames
      frames.bufferedAmountLowThreshold = 2_048
      frames.onbufferedamountlow = () => sendView(run)
      frames.onclose = () => {
        if (!run.fast) return
        run.fast = false
        sendView(run, true, true)
      }
      channel.onmessage = ({ data }) => {
        if (data === "alive" || data === "latest" || data === "fast") run.lastReply = performance.now()
        if (data === "fast") {
          run.fast = true
          sendView(run, true, true)
        }
        if (data === "latest") sendView(run, true, true)
        if (data === "reconnect") fail(run, new Error("จอกำลังเปิดใหม่"))
      }
      channel.onopen = async () => {
        if (runRef.current !== run) return
        run.connected = true
        run.lastReply = performance.now()
        clearTimeout(run.expires)
        sendView(run, true, true)
        let lastTick = performance.now()
        run.heartbeat = setInterval(() => {
          const now = performance.now()
          // Give a suspended tab a heartbeat to resume before replacing its peer.
          if (now - lastTick > 3_000) run.lastReply = now
          lastTick = now
          if (now - run.lastReply > 6_000) fail(run, new Error("จอปลายทางตัดการเชื่อมต่อ"))
          else sendView(run, true, true)
        }, mirrorHeartbeatMs)
        setStage("live")
        setQr("")
        setPanel(false)
        if (!run.pair) return
        try {
          await mirrorRequest({ action: "remember", id, round, previousId: savedRef.current }, signal)
          if (runRef.current !== run) return
          savedRef.current = id
          setSaved(id)
          run.remembered = true
          channel.send("remembered")
          localStorage.setItem(storageKey, id)
        } catch {
          if (runRef.current === run) {
            setError("จอเชื่อมแล้ว แต่จำจอนี้ไม่ได้")
            setPanel(true)
          }
        }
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
          sendView(run, true, true)
        }
      }
      const sdp = await mirrorDescription(peer, "offer", signal)
      await mirrorRequest({ action: "offer", id, round, sdp }, signal)
      const reply = await waitForMirror<MirrorHostSignal>({ action: "host", id, round }, (event) => !!event.answer, signal)
      if (reply.answer) {
        clearTimeout(run.expires)
        run.expires = setTimeout(() => fail(run, new Error("จอยังเชื่อมต่อไม่ได้")), 12_000)
        await peer.setRemoteDescription({ type: "answer", sdp: reply.answer })
      }
    } catch (issue) { fail(run, issue) }
  }

  function stop() {
    clearTimeout(retry.current)
    const run = runRef.current
    runRef.current = null
    stopRun(run)
    setStage("idle")
    setQr("")
    setPanel(false)
  }

  const connected = stage === "live"

  return (
    <div className={styles.host}>
      <button type="button" className={styles.hostToggle} data-connected={connected}
        aria-expanded={panel} aria-controls="checkout-mirror-pairing"
        onClick={() => stage === "idle" ? void start(saved ?? undefined) : setPanel(!panel)}>
        {connected || saved && stage !== "idle" ? "จอนอก" : saved ? "เชื่อมจอเดิม" : "เพิ่มจอ"}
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
          {error && <span>{error}</span>}
        </p>
        <div className={styles.pairActions}>
          {stage === "approve" && <button type="button" className={styles.primary}
            onClick={() => { if (runRef.current) void connect(runRef.current) }}>อนุญาตจอนี้</button>}
          {((saved && ["connecting", "interrupted", "live", "error"].includes(stage)) || stage === "error") && (
            <button type="button" onClick={() => void start()}>{saved ? "เปลี่ยนจอ" : "สร้าง QR ใหม่"}</button>
          )}
          <button type="button" onClick={stop}>{connected ? "หยุดส่งจอ" : "ปิด"}</button>
        </div>
      </section>}
    </div>
  )
}
