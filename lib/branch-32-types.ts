export const receiptKinds = {
  cash: "บิลเงินสด 32พานิช",
  supplier: "ใบวางบิลซัพพลายเออร์",
} as const

export type ReceiptKind = keyof typeof receiptKinds
export const defaultReceiptReceiver = "TEE"

const bangkokReceiptDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bangkok",
  dateStyle: "short",
})

export function receiptDay(now = new Date()) {
  return bangkokReceiptDate.format(now)
}

export type BranchPhoto = { imageId: string; version: number }

export type Receipt = {
  id: string
  kind: ReceiptKind | null
  date: string
  customer: string
  receiver: string
  text: string
  notes: string
  imageId: string
  createdAt: string
  updatedAt: string
}

export type ReceiptFields = Pick<Receipt, "date" | "customer" | "receiver" | "text" | "notes">
