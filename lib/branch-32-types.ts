export const receiptKinds = {
  cash: "บิลเงินสด 32พานิช",
  supplier: "ใบวางบิลซัพพลายเออร์",
} as const

export type ReceiptKind = keyof typeof receiptKinds
export const defaultReceiptReceiver = "TEE"
export const receiptTotalMaxLength = 12

const bangkokReceiptDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Bangkok",
  dateStyle: "short",
})

export function receiptDay(now = new Date()) {
  return bangkokReceiptDate.format(now)
}

export function offsetReceiptDay(day: string, offset: number) {
  const next = new Date(Date.parse(day + "T00:00:00Z") + offset * 86400000)
  if (next.getUTCFullYear() > 9999) return "9999-12-31"
  if (next.getUTCFullYear() < 1) return "0001-01-01"
  return next.toISOString().slice(0, 10)
}

export type BranchPhoto = { imageId: string; version: number }

export type Receipt = {
  id: string
  kind: ReceiptKind | null
  date: string
  customer: string
  total: string
  receiver: string
  text: string
  notes: string
  imageId: string
  createdAt: string
  updatedAt: string
}

export type ReceiptFields = Pick<Receipt, "date" | "customer" | "total" | "receiver" | "text" | "notes">
