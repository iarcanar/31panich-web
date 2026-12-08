import { mirrorApi } from "@/lib/branch-32-mirror-types"

export class MirrorRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

export async function mirrorRequest<T>(body: object, signal?: AbortSignal, keepalive = false): Promise<T> {
  const response = await fetch(mirrorApi, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), cache: "no-store", signal, keepalive,
  })
  const data = await response.json()
  if (!response.ok) throw new MirrorRequestError(response.status, data.error || "เชื่อมจอไม่สำเร็จ")
  return data as T
}

export async function waitForMirror<T>(
  body: object, ready: (data: T) => boolean, signal: AbortSignal, maxDelay = 3_000,
) {
  for (let attempt = 0;; attempt++) {
    signal.throwIfAborted()
    const data = await mirrorRequest<T>(body, signal)
    if (ready(data)) return data
    await new Promise((resolve) => setTimeout(resolve, Math.min(maxDelay, 700 * 2 ** Math.floor(attempt / 6))))
  }
}

export async function mirrorDescription(peer: RTCPeerConnection, type: "offer" | "answer", signal: AbortSignal) {
  signal.throwIfAborted()
  await peer.setLocalDescription(type === "offer" ? await peer.createOffer() : await peer.createAnswer())
  signal.throwIfAborted()
  if (peer.iceGatheringState !== "complete") {
    await new Promise<void>((resolve, reject) => {
      function done() {
        clearTimeout(timer)
        peer.removeEventListener("icegatheringstatechange", ready)
        signal.removeEventListener("abort", aborted)
      }
      function ready() {
        if (peer.iceGatheringState === "complete") { done(); resolve() }
      }
      function aborted() { done(); reject(signal.reason) }
      const timer = setTimeout(() => { done(); resolve() }, 4_000)
      peer.addEventListener("icegatheringstatechange", ready)
      signal.addEventListener("abort", aborted, { once: true })
    })
  }
  const sdp = peer.localDescription?.sdp
  if (!sdp || !/^a=candidate:.*\styp host(?:\s|$)/m.test(sdp)) {
    throw new Error("อุปกรณ์ยังเชื่อมทางตรงไม่ได้ ตรวจว่าใช้ Wi‑Fi เดียวกันแล้วลองสร้าง QR ใหม่")
  }
  return sdp
}
