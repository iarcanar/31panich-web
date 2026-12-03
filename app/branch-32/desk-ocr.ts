import { createWorker, OEM, PSM } from "tesseract.js"

export async function readReceiptPhoto(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error("Could not read the receipt photo")
  const photo = await response.blob()
  const worker = await createWorker(["tha", "eng"], OEM.LSTM_ONLY)
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    const { data } = await worker.recognize(photo)
    return data.text.trim()
  } finally {
    await worker.terminate()
  }
}
