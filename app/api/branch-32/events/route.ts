import { branchDevStore, receiptChannel, ReceiptError, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { redis } from "@/lib/blob-store"

export const dynamic = "force-dynamic"
export const maxDuration = 120

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    if (!redis && process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบซิงก์ยังไม่พร้อม")
    const encoder = new TextEncoder()
    let cleanup = () => {}
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false
        const subscriber = redis?.subscribe<string>(receiptChannel)
        const send = (message: string) => {
          if (!closed) controller.enqueue(encoder.encode(message))
        }
        const change = () => send("event: change\ndata: change\n\n")
        const opening = () => send("event: opening\ndata: change\n\n")
        const notes = () => send("event: notes\ndata: change\n\n")
        const heartbeat = setInterval(() => send(": keepalive\n\n"), 15000)
        const expiry = setTimeout(() => close(), 105000)
        function close(cancelled = false) {
          if (closed) return
          closed = true
          clearInterval(heartbeat)
          clearTimeout(expiry)
          request.signal.removeEventListener("abort", closeOnAbort)
          if (subscriber) {
            subscriber.removeAllListeners()
            void subscriber.unsubscribe().catch(() => {})
          } else {
            branchDevStore.events.off("change", change)
            branchDevStore.events.off("opening", opening)
            branchDevStore.events.off("notes", notes)
          }
          if (!cancelled) controller.close()
        }
        const closeOnAbort = () => close()
        cleanup = () => close(true)
        request.signal.addEventListener("abort", closeOnAbort, { once: true })
        send("retry: 3000\n\n")
        if (subscriber) {
          subscriber.on("subscribe", change)
          subscriber.on("message", ({ message }) => {
            if (message === "opening") opening()
            else if (message === "notes") notes()
            else change()
          })
          subscriber.on("error", closeOnAbort)
        } else {
          branchDevStore.events.on("change", change)
          branchDevStore.events.on("opening", opening)
          branchDevStore.events.on("notes", notes)
          change()
        }
        if (request.signal.aborted) close()
      },
      cancel() {
        cleanup()
      },
    })
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "private, no-cache, no-store, no-transform",
        "X-Accel-Buffering": "no",
      },
    })
  } catch (error) {
    return receiptResponse(error)
  }
}
