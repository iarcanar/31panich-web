import { createBranchSession, destroyBranchSession } from "@/lib/branch-32-auth"
import { verifyBranchCredentials } from "@/lib/branch-32-credentials"
import { receiptBody, receiptJSON, receiptResponse, requireBranchOrigin } from "@/lib/branch-32"

export async function POST(request: Request) {
  try {
    requireBranchOrigin(request)
    const body = await receiptBody(request)
    if (body.action === "logout") {
      await destroyBranchSession()
      return receiptJSON({ ok: true })
    }
    const { username, password } = body
    if (typeof username !== "string" || !username.trim() || username.length > 120
      || typeof password !== "string" || !password || password.length > 128) {
      return receiptJSON({ error: "กรุณากรอกชื่อผู้ใช้และรหัสผ่าน" }, 400)
    }
    const user = await verifyBranchCredentials(username.trim(), password)
    if (!user || (user.role !== "admin" && user.role !== "manager")) {
      return receiptJSON({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" }, 401)
    }
    await createBranchSession(user.id)
    return receiptJSON({ ok: true })
  } catch (error) {
    return receiptResponse(error)
  }
}
