import type { BranchPhoto } from "@/lib/branch-32-types"

export const maxBranchSourceSize = 25 * 1024 * 1024
const maxBranchPhotoSize = 15 * 1024 * 1024
export const branchPhotoTypes = "image/*,.heic,.heif,.tif,.tiff"

export type SignedBranchPhoto = BranchPhoto & { signature: string }

export function branchPhotoUrl(endpoint: string, id: string, imageId: string) {
  return endpoint + "?" + new URLSearchParams({ id, imageId })
}

function encodePhoto(canvas: HTMLCanvasElement, quality: number, type: string) {
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
}

export async function prepareBranchPhoto(file: File, catalog = false): Promise<File> {
  if (!catalog && file.type === "image/jpeg" && file.size <= 80 * 1024) return file
  let bitmap: ImageBitmap | undefined
  let url: string | undefined
  try {
    if (typeof createImageBitmap === "function") {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => undefined)
    }
    const source = bitmap ?? new Image()
    if (source instanceof HTMLImageElement) {
      url = URL.createObjectURL(file)
      source.src = url
      await source.decode()
    }
    const { width, height } = source
    const long = Math.max(width, height)
    const short = Math.min(width, height)
    if (!short) return file
    const scale = catalog ? Math.min(1, 1600 / long) : long / short >= 2.4
      ? Math.min(1, 3840 / long, 1370 / short, Math.max(2600 / long, 600 / short))
      : Math.min(1, 1660 / long, 1370 / short)
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) return file
    context.fillStyle = "#fff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    bitmap?.close()
    bitmap = undefined
    const type = catalog ? "image/webp" : "image/jpeg"
    let result = await encodePhoto(canvas, catalog ? 0.8 : 0.73, type)
    if (result && !catalog && result.size > 180 * 1024) result = await encodePhoto(canvas, 0.63, type) ?? result
    if (!result || result.size >= file.size) return file
    const extension = result.type === "image/webp" ? ".webp" : result.type === "image/png" ? ".png" : ".jpg"
    return new File([result], file.name.replace(/\.[^.]*$/, "") + extension, { type: result.type })
  } catch {
    return file
  } finally {
    bitmap?.close()
    if (url) URL.revokeObjectURL(url)
  }
}

async function signPhoto(endpoint: string, id: string) {
  const signing = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
    signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(20000) : undefined,
  })
  const data = await signing.json().catch(() => ({}))
  if (!signing.ok) throw Error(data.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")
  return data as { uploadUrl: string; params: Record<string, string> }
}

export async function uploadBranchPhoto(endpoint: string, id: string, file: File, alreadyPrepared = false): Promise<SignedBranchPhoto> {
  const [data, prepared] = await Promise.all([signPhoto(endpoint, id), alreadyPrepared ? file : prepareBranchPhoto(file)])
  if (prepared.size > maxBranchPhotoSize) throw Error("ย่อภาพนี้ไม่สำเร็จ กรุณาเลือกภาพขนาดไม่เกิน 15 MB")
  const form = new FormData()
  for (const [key, value] of Object.entries(data.params)) form.append(key, String(value))
  form.append("file", prepared)
  const response = await fetch(data.uploadUrl, { method: "POST", body: form })
  if (!response.ok) throw Error("อัปโหลดภาพไม่สำเร็จ")
  const image = await response.json()
  return { imageId: image.public_id, version: image.version, signature: image.signature }
}
