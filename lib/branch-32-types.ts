export const receiptKinds = {
  cash: "บิลเงินสด 32พานิช",
  supplier: "ใบวางบิลซัพพลายเออร์",
} as const

export type ReceiptKind = keyof typeof receiptKinds
export const defaultReceiptReceiver = "TEE"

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
  ocrStatus: "idle" | "reading" | "done" | "failed"
}

export type ReceiptFields = Pick<Receipt, "date" | "customer" | "receiver" | "text" | "notes">
