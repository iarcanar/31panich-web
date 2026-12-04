import { accountUnlocked, clearAccountUnlock, unlockAccount } from "@/lib/branch-32-auth"
import { branchUsername, updateBranchCredentials, verifyAccountPasscode } from "@/lib/branch-32-credentials"
import { receiptBody, ReceiptError, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"

export async function POST(request: Request) {
  try {
    const user = await requireBranchUser(request)
    const { code } = await receiptBody(request)
    await verifyAccountPasscode(user.id, code)
    const username = await branchUsername(user.id)
    await unlockAccount(user.id)
    return receiptJSON({ username })
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireBranchUser(request)
    if (!await accountUnlocked(user.id)) {
      throw new ReceiptError(403, "กรุณายืนยันรหัสอีกครั้ง")
    }
    const body = await receiptBody(request)
    const username = typeof body.username === "string" ? body.username.trim() : ""
    const password = body.password ?? ""
    if (!/^[^\s\p{Cc}]{1,80}$/u.test(username)) {
      throw new ReceiptError(400, "ชื่อผู้ใช้ต้องไม่เกิน 80 ตัวอักษร และไม่มีช่องว่าง")
    }
    if (typeof password !== "string" || (password && (!password.trim() || password.length < 4 || password.length > 128))) {
      throw new ReceiptError(400, "รหัสผ่านใหม่ต้องมี 4–128 ตัวอักษร")
    }
    await updateBranchCredentials(user.id, username, password)
    await clearAccountUnlock()
    return receiptJSON({ ok: true })
  } catch (error) {
    return receiptResponse(error)
  }
}
