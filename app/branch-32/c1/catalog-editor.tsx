"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import {
  maxCatalogBarcodeLength, maxCatalogSalesUnits, normalizeCatalogBarcode, stockKinds, validCatalogBarcode, validCatalogPrice,
  validCatalogQuantity, type CatalogCategory, type CatalogMeasure, type CatalogProduct, type CatalogUnit,
  type CatalogUnits, type StockKind,
} from "@/lib/branch-32-catalog-types"
import {
  branchPhotoTypes, branchPhotoUrl, maxBranchSourceSize, prepareBranchPhoto, uploadBranchPhoto, type SignedBranchPhoto,
} from "../desk-photo"
import { catalogError, catalogPhotoEndpoint, catalogRequest } from "./catalog-client"
import s from "./catalog.module.css"

type ProductDraft = { kind: "product"; id: string; product?: CatalogProduct; barcode?: string }
type TemplateDraft = { kind: "category"; category: CatalogCategory }
const blankSale: CatalogUnit = { unit: "", quantity: "1", price: "", barcode: "" }

function NumberField({ label, value, onChange, count = false }: {
  label: string; value: string; onChange: (value: string) => void; count?: boolean
}) {
  return <label>{label}<input inputMode={count ? "numeric" : "decimal"} required maxLength={15}
    value={value} onChange={(event) => onChange(event.target.value.replace(",", "."))} /></label>
}

function MeasureFields({ measure, onChange, stockUnit, stockKind }: {
  measure: CatalogMeasure; onChange: (measure: CatalogMeasure) => void; stockUnit: string; stockKind: StockKind
}) {
  return <div className={s.fields}>
    <label>ชื่อหน่วย<input required maxLength={30} value={measure.unit} onChange={(event) => onChange({ ...measure, unit: event.target.value })} /></label>
    <NumberField label={stockUnit ? "จำนวน " + stockUnit + " ต่อหน่วย" : "จำนวนหน่วยสต็อกต่อหน่วย"}
      count={stockKind === "count"} value={measure.quantity}
      onChange={(quantity) => onChange({ ...measure, quantity })} />
  </div>
}

export default function CatalogEditor({ categories, draft, onClose, onSaved, onCategorySaved }: {
  categories: CatalogCategory[]
  draft: ProductDraft | TemplateDraft
  onClose: () => void
  onSaved: (product: CatalogProduct) => void
  onCategorySaved: (category: CatalogCategory) => void
}) {
  const template = draft.kind === "category" ? draft.category : null
  const product = draft.kind === "product" ? draft.product : undefined
  const scanned = draft.kind === "product" ? draft.barcode : undefined
  const [name, setName] = useState(template?.name ?? product?.name ?? "")
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? "")
  const [units, setUnits] = useState<CatalogUnits | null>(template?.units ?? product?.units ?? null)
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoUrl, setPhotoUrl] = useState("")
  const [photoReadError, setPhotoReadError] = useState(false)
  const [removePhoto, setRemovePhoto] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [photoError, setPhotoError] = useState("")
  const submitPending = useRef(false)
  const uploaded = useRef<{ file: File; signed: SignedBranchPhoto } | null>(null)
  const inputId = useId()

  useEffect(() => {
    setPhotoReadError(false)
    if (photo) {
      const url = URL.createObjectURL(photo)
      setPhotoUrl(url)
      return () => URL.revokeObjectURL(url)
    }
    setPhotoUrl(product?.photo && !removePhoto
      ? branchPhotoUrl(catalogPhotoEndpoint, product.id, product.photo.imageId) : "")
  }, [photo, product, removePhoto])

  function applyCategory(id: string) {
    const category = categories.find((item) => item.id === id)
    if (category) setUnits({
      ...category.units,
      sales: category.units.sales.map((sale, index) => ({ ...sale, barcode: !index ? scanned ?? "" : "" })),
    })
  }

  function selectCategory(id: string) {
    if (!product) applyCategory(id)
    setCategoryId(id)
  }

  async function attach(file?: File) {
    if (!file || preparing) return
    setPhotoError("")
    if (!file.type.startsWith("image/") && !/\.(heic|heif|tiff?|jpe?g|png|webp|avif|bmp|gif)$/i.test(file.name)) {
      setPhotoError("กรุณาเลือกไฟล์ภาพ")
      return
    }
    if (file.size > maxBranchSourceSize) {
      setPhotoError("กรุณาเลือกภาพต้นฉบับขนาดไม่เกิน 25 MB")
      return
    }
    setPreparing(true)
    try {
      const prepared = await prepareBranchPhoto(file, true)
      if (prepared.size > 15 * 1024 * 1024) {
        setPhotoError("ย่อภาพนี้ไม่สำเร็จ กรุณาเลือกภาพอื่นหรือบันทึกโดยไม่แนบภาพ")
        return
      }
      uploaded.current = null
      setPhoto(prepared)
      setRemovePhoto(false)
    } finally {
      setPreparing(false)
    }
  }

  const ready = !!(name.trim() && units && (template || categoryId) && units.stockUnit.trim() &&
    [units.purchase, ...units.sales].every(({ unit, quantity }) => unit.trim() && validCatalogQuantity(quantity.trim(), units.stockKind)) &&
    (template || units.sales.every(({ price, barcode }) => validCatalogPrice(price.trim()) &&
      (!barcode.trim() || validCatalogBarcode(normalizeCatalogBarcode(barcode))))))

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!units || !ready || preparing || submitPending.current) return
    submitPending.current = true
    setSaving(true)
    setError("")
    try {
      if (draft.kind === "category") {
        const { category } = await catalogRequest<{ category: CatalogCategory }>("", "PATCH", {
          id: draft.category.id, revision: draft.category.revision, name, units,
        })
        onCategorySaved(category)
        return
      }
      if (photo && uploaded.current?.file !== photo) {
        uploaded.current = { file: photo, signed: await uploadBranchPhoto(catalogPhotoEndpoint, draft.id, photo, true) }
      }
      const { product: saved } = await catalogRequest<{ product: CatalogProduct }>("", "POST", {
        id: draft.id, revision: product?.revision ?? null, name, categoryId, units,
        photo: photo ? uploaded.current?.signed : removePhoto ? null : undefined,
      })
      onSaved(saved)
    } catch (error) {
      setError(catalogError(error))
    } finally {
      submitPending.current = false
      setSaving(false)
    }
  }

  const scannedIndex = units?.sales.findIndex(({ barcode }) => barcode === scanned) ?? -1
  return (
    <section className={s.panel} aria-labelledby="catalog-form">
      <div className={s.panelHead}>
        <h2 id="catalog-form">{template ? "แก้ไขแม่แบบประเภทสินค้า" : product ? "แก้ไขสินค้า" : "สินค้าใหม่"}</h2>
        <button type="button" className={s.textButton} onClick={onClose} disabled={saving}>กลับไปสแกน</button>
      </div>
      {product && <p className={s.status}>รหัสสินค้า <code>{product.code}</code></p>}
      {scanned && <p className={s.status}>บาร์โค้ดใหม่ <code>{scanned}</code></p>}
      {template && <p className={s.muted}>ค่าเริ่มต้นนี้ใช้เมื่อเลือกแม่แบบสำหรับสินค้า</p>}
      <form onSubmit={(event) => void save(event)}>
        <fieldset className={s.editor} disabled={saving}>
          <div className={s.fields}>
            <label>{template ? "ชื่อประเภท" : "ชื่อสินค้า"}<input required maxLength={template ? 60 : 160}
              placeholder={template ? undefined : "เช่น น็อตสแตนเลส M6"} value={name} onChange={(event) => setName(event.target.value)} /></label>
            {!template && <label>ประเภทสินค้า
              <select aria-label="ประเภทสินค้า" required value={categoryId} onChange={(event) => selectCategory(event.target.value)}>
                <option value="" disabled>เลือกประเภท</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>}
          </div>
          {units && (
            <>
              <div className={s.unitSection}>
                <h3>หน่วยสต็อก</h3>
                <div className={s.fields}>
                  <label>วิธีนับ
                    <select aria-label="วิธีนับ" value={units.stockKind} onChange={(event) => setUnits({ ...units, stockKind: event.target.value as StockKind })}>
                      {Object.entries(stockKinds).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </label>
                  <label>หน่วยที่เก็บในสต็อก<input required maxLength={30} value={units.stockUnit}
                    onChange={(event) => setUnits({ ...units, stockUnit: event.target.value })} /></label>
                </div>
              </div>
              <div className={s.unitSection}>
                <h3>หน่วยซื้อ</h3>
                <MeasureFields measure={units.purchase} stockUnit={units.stockUnit} stockKind={units.stockKind}
                  onChange={(purchase) => setUnits({ ...units, purchase })} />
              </div>
              <div className={s.unitSection}>
                <div className={s.panelHead}>
                  <h3>หน่วยขาย</h3>
                  <button type="button" className={s.textButton} disabled={units.sales.length >= maxCatalogSalesUnits}
                    onClick={() => setUnits({ ...units, sales: [...units.sales, { ...blankSale }] })}>+ เพิ่มหน่วยขาย</button>
                </div>
                {scanned && units.sales.length > 1 && (
                  <label>บาร์โค้ดที่สแกนใช้กับหน่วย
                    <select aria-label="บาร์โค้ดที่สแกนใช้กับหน่วย" value={scannedIndex < 0 ? "" : scannedIndex} onChange={(event) => {
                      const selected = Number(event.target.value)
                      setUnits({ ...units, sales: units.sales.map((row, index) => ({
                        ...row, barcode: index === selected ? scanned : row.barcode === scanned ? "" : row.barcode,
                      })) })
                    }}>
                      <option value="" disabled>เลือกหน่วยขาย</option>
                      {units.sales.map((row, index) => <option key={index} value={index} disabled={!!row.barcode && row.barcode !== scanned}>{row.unit || "หน่วย " + (index + 1)}</option>)}
                    </select>
                  </label>
                )}
                {units.sales.map((sale, index) => {
                  const update = (fields: Partial<CatalogUnit>) => setUnits({ ...units, sales: units.sales.map((row, i) => i === index ? { ...row, ...fields } : row) })
                  return <fieldset className={s.saleUnit} key={index}>
                    <legend>หน่วยขาย {index + 1}</legend>
                    <MeasureFields measure={sale} stockUnit={units.stockUnit} stockKind={units.stockKind} onChange={update} />
                    {!template && <div className={s.fields}>
                      <NumberField label="ราคาขาย (บาท)" value={sale.price} onChange={(price) => update({ price })} />
                      <label>บาร์โค้ดหรือ QR ของหน่วยนี้<input maxLength={maxCatalogBarcodeLength} value={sale.barcode} autoCapitalize="off" autoComplete="off" spellCheck={false}
                        onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault() }}
                        onChange={(event) => update({ barcode: event.target.value })} /></label>
                    </div>}
                    {units.sales.length > 1 && <button type="button" className={s.textButton}
                      onClick={() => setUnits({ ...units, sales: units.sales.filter((_, i) => i !== index) })}>เอาหน่วยนี้ออก</button>}
                  </fieldset>
                })}
              </div>
            </>
          )}
          {!template && <section className={s.unitSection} aria-labelledby={inputId + "-heading"}>
            <div className={s.panelHead}><h3 id={inputId + "-heading"}>รูปสินค้า</h3><small className={s.muted}>ไม่บังคับ</small></div>
            <div className={s.photoBlock}>
              {photoUrl && !photoReadError && <img src={photoUrl} className={s.preview} alt="รูปสินค้าที่แนบ" onError={() => setPhotoReadError(true)} />}
              <div>
                <div className={s.actions}>
                  <label className={s.outline}>เลือกไฟล์ภาพ<input className={s.visuallyHidden} type="file" accept={branchPhotoTypes} disabled={preparing}
                    onChange={(event) => { void attach(event.target.files?.[0]); event.target.value = "" }} /></label>
                  <label className={s.outline + " " + s.capture}>ถ่ายรูป<input className={s.visuallyHidden} type="file" accept="image/*" capture="environment" disabled={preparing}
                    onChange={(event) => { void attach(event.target.files?.[0]); event.target.value = "" }} /></label>
                  {(photo || product?.photo && !removePhoto) && <button type="button" disabled={preparing} className={s.textButton}
                    onClick={() => { setPhoto(null); setRemovePhoto(true); uploaded.current = null; setPhotoError("") }}>เอารูปออก</button>}
                </div>
                <p className={s.muted}>{preparing ? "กำลังย่อรูป…" : photo
                  ? photo.name + " · " + Math.max(1, Math.round(photo.size / 1024)) + " KB"
                  : "ระบบย่อรูปอัตโนมัติ"}</p>
              </div>
            </div>
            {photoError && <p className={s.error} role="alert">{photoError}</p>}
          </section>}
        </fieldset>
        {error && <p className={s.error} role="alert">{error}</p>}
        <footer className={s.savebar}>
          {!ready && <small className={s.muted}>{template ? "กรอกชื่อและหน่วยให้ครบ" : "กรอกชื่อ ประเภท หน่วย และราคาขายให้ครบ"}</small>}
          <button className={s.primary} type="submit" disabled={!ready || saving || preparing}>
            {saving ? "กำลังบันทึก…" : template ? "บันทึกแม่แบบ" : "บันทึกสินค้า"}
          </button>
        </footer>
      </form>
    </section>
  )
}
