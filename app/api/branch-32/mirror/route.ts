import { ReceiptError, receiptBody, receiptJSON, receiptResponse, requireBranchOrigin, requireBranchUser } from "@/lib/branch-32"
import {
  claimMirrorSession, closeMirrorSession, createMirrorSession, readMirrorHost, readMirrorViewer,
  rememberMirrorSession, resumeMirrorSession, setMirrorAnswer, setMirrorOffer,
} from "@/lib/branch-32-mirror"
import { isMirrorId, isMirrorSecret } from "@/lib/branch-32-mirror-types"

function signal(value: unknown) {
  if (typeof value !== "string" || value.length > 12_000 || !value.startsWith("v=0") ||
      !/^m=application .+ UDP\/DTLS\/SCTP webrtc-datachannel\s*$/m.test(value) ||
      value.split(/^m=/m).length !== 2) {
    throw new ReceiptError(400, "ข้อมูลเชื่อมจอไม่ถูกต้อง")
  }
  return value
}

export async function POST(request: Request) {
  try {
    requireBranchOrigin(request)
    if (Number(request.headers.get("content-length")) > 20_000) throw new ReceiptError(413, "ข้อมูลจับคู่ใหญ่เกินกำหนด")
    const body = await receiptBody(request)
    if (body.action === "create") {
      const user = await requireBranchUser(request)
      return receiptJSON(await createMirrorSession(user.id))
    }
    if (!isMirrorId(body.id)) throw new ReceiptError(400, "รหัสจับคู่ไม่ถูกต้อง")
    const id = body.id
    if (body.action === "claim" || body.action === "viewer" || body.action === "answer") {
      if (!isMirrorSecret(body.viewer)) throw new ReceiptError(400, "ข้อมูลจอไม่ถูกต้อง")
      if (body.action === "viewer") return receiptJSON(await readMirrorViewer(id, body.viewer, body.remembered === true))
      if (body.action === "answer") {
        if (!isMirrorId(body.round)) throw new ReceiptError(400, "รอบเชื่อมต่อไม่ถูกต้อง")
        await setMirrorAnswer(id, body.viewer, body.round, signal(body.sdp))
      }
      else {
        if (!isMirrorSecret(body.code)) throw new ReceiptError(400, "ข้อมูล QR ไม่ถูกต้อง")
        await claimMirrorSession(id, body.code, body.viewer)
      }
      return receiptJSON({ ok: true })
    }
    const user = await requireBranchUser(request)
    if (body.action === "resume") return receiptJSON(await resumeMirrorSession(id, user.id))
    if (!isMirrorId(body.round)) throw new ReceiptError(400, "รอบเชื่อมต่อไม่ถูกต้อง")
    const round = body.round
    switch (body.action) {
      case "host": return receiptJSON(await readMirrorHost(id, user.id, round))
      case "offer": await setMirrorOffer(id, user.id, round, signal(body.sdp)); break
      case "remember": await rememberMirrorSession(id, user.id, round, isMirrorId(body.previousId) ? body.previousId : undefined); break
      case "close": await closeMirrorSession(id, user.id, round); break
      default: throw new ReceiptError(400, "คำขอจับคู่ไม่ถูกต้อง")
    }
    return receiptJSON({ ok: true })
  } catch (error) {
    return receiptResponse(error)
  }
}
