import Big from "big.js"
import { receiptBody, ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import { barcodeKey, catalogBarcode, findCatalogProduct } from "@/lib/branch-32-catalog"
import { readStockSnapshot, saveStockCount } from "@/lib/branch-32-stock"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const params = new URL(request.url).searchParams
    const offset = Number(params.get("offset") ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) throw new ReceiptError(400, "เลขหน้าประวัติไม่ถูกต้อง")
    if (params.has("barcode")) {
      const barcode = catalogBarcode(params.get("barcode"))
      const product = await findCatalogProduct(barcode)
      if (!product) throw new ReceiptError(404, "ไม่พบรหัสสินค้านี้ใน C1")
      const snapshot = await readStockSnapshot(product.id, offset)
      const key = barcodeKey(barcode)
      const unitIndex = snapshot.product.units.sales.findIndex((sale) => sale.barcode && barcodeKey(sale.barcode) === key)
      if (unitIndex < 0 && snapshot.product.code !== barcode) throw new ReceiptError(409, "บาร์โค้ดเปลี่ยนแล้ว กรุณาสแกนใหม่")
      return receiptJSON({ ...snapshot, matchedUnitKey: unitIndex < 0 ? "base" : "sale:" + unitIndex })
    }
    return receiptJSON(await readStockSnapshot(receiptId(params.get("id")), offset))
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    const actor = await requireBranchUser(request)
    const body = await receiptBody(request)
    const stockRevision = body.stockRevision === null ? null : receiptId(body.stockRevision)
    const reason = typeof body.reason === "string" ? body.reason.trim() : ""
    if (reason.length > 160 || (stockRevision && !reason)) throw new ReceiptError(400, "กรุณากรอกเหตุผลการนับใหม่ไม่เกิน 160 ตัวอักษร")
    if (typeof body.count !== "string" || !/^\d{1,8}(\.\d{1,6})?$/.test(body.count.trim())) {
      throw new ReceiptError(400, "กรุณากรอกจำนวนที่นับได้")
    }
    const unitKey = body.unitKey
    if (typeof unitKey !== "string" || unitKey.length > 10) {
      throw new ReceiptError(400, "กรุณาเลือกหน่วยที่นับ")
    }
    const movement = await saveStockCount({
      productId: receiptId(body.productId),
      productRevision: receiptId(body.productRevision),
      stockRevision,
      requestId: receiptId(body.requestId),
      unitKey,
      count: new Big(body.count.trim()).toFixed(),
      reason: reason || "ยอดยกมา",
    }, actor)
    return receiptJSON({ movement })
  } catch (error) {
    return receiptResponse(error)
  }
}
