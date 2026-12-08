import { receiptBody, ReceiptError, receiptId, receiptJSON, receiptResponse, requireBranchUser } from "@/lib/branch-32"
import {
  catalogBarcode, catalogCategoryId, catalogNameInUse, catalogRevision, catalogText, findCatalogProduct, listCatalogCategories,
  listCatalogProducts, readCatalogProduct, readCatalogUnits, saveCatalogCategory, saveCatalogProduct,
} from "@/lib/branch-32-catalog"
import { verifyBranchPhoto } from "@/lib/branch-32-photo"

export const dynamic = "force-dynamic"

export async function GET(request: Request) {
  try {
    await requireBranchUser(request)
    const params = new URL(request.url).searchParams
    if (params.has("categories")) return receiptJSON({ categories: await listCatalogCategories() })
    if (params.has("barcode")) return receiptJSON({ product: await findCatalogProduct(catalogBarcode(params.get("barcode"))) })
    if (params.has("name")) return receiptJSON({ nameInUse: await catalogNameInUse(catalogText(params.get("name"), 160, "กรุณากรอกชื่อสินค้าไม่เกิน 160 ตัวอักษร")) })
    if (params.has("id")) {
      const product = await readCatalogProduct(receiptId(params.get("id")))
      if (!product) throw new ReceiptError(404, "ไม่พบสินค้า")
      return receiptJSON({ product })
    }
    if (params.has("offset")) {
      const offset = Number(params.get("offset"))
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000) throw new ReceiptError(400, "เลขหน้ารายการไม่ถูกต้อง")
      return receiptJSON(await listCatalogProducts(offset))
    }
    const [categories, page] = await Promise.all([listCatalogCategories(), listCatalogProducts(0)])
    return receiptJSON({ categories, ...page })
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = receiptId(body.id)
    const expected = catalogRevision(body.revision)
    const name = catalogText(body.name, 160, "กรุณากรอกชื่อสินค้าไม่เกิน 160 ตัวอักษร")
    const categoryId = catalogCategoryId(body.categoryId)
    const categoryRevision = body.categoryRevision === undefined ? undefined : catalogRevision(body.categoryRevision)
    const units = readCatalogUnits(body.units)
    const photo = body.photo === undefined
      ? (await readCatalogProduct(id))?.photo
      : body.photo === null ? undefined : verifyBranchPhoto("catalog", id, body.photo)
    const product = await saveCatalogProduct({ id, name, categoryId, units, photo }, expected, body.uniqueName === true, categoryRevision)
    return receiptJSON({ product }, expected ? 200 : 201)
  } catch (error) {
    return receiptResponse(error)
  }
}

export async function PATCH(request: Request) {
  try {
    await requireBranchUser(request)
    const body = await receiptBody(request)
    const id = catalogCategoryId(body.id)
    const revision = catalogRevision(body.revision)
    const name = catalogText(body.name, 60, "กรุณากรอกชื่อประเภทไม่เกิน 60 ตัวอักษร")
    const units = readCatalogUnits(body.units, true)
    return receiptJSON(await saveCatalogCategory({ id, name, revision, units }, revision))
  } catch (error) {
    return receiptResponse(error)
  }
}
