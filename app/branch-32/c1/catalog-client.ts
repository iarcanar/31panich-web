export const catalogPhotoEndpoint = "/api/branch-32/catalog/photo"

export async function catalogRequest<T>(query = "", method = "GET", body?: object): Promise<T> {
  const response = await fetch("/api/branch-32/catalog" + query, {
    method, cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")
  return result
}

export function catalogError(error: unknown) {
  return error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง"
}
