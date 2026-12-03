export type Receipt = {
  id: string
  date: string
  customer: string
  receiver: string
  text: string
  imageId: string
  createdAt: string
  updatedAt: string
  ocrStatus: "idle" | "reading" | "done" | "failed"
}

export type ReceiptFields = Pick<Receipt, "date" | "customer" | "receiver" | "text">
