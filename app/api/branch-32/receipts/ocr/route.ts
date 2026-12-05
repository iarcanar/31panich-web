import { receiptJSON } from "@/lib/branch-32"

function ocrDisabled() {
  return receiptJSON({ error: "ปิดการอ่านภาพแล้ว กรุณาโหลดหน้าใหม่เพื่อแนบภาพบิล" }, 410)
}

export const POST = ocrDisabled
export const PATCH = ocrDisabled
