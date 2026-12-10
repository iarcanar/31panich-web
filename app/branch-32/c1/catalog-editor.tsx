"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import {
  catalogBarcodePreview, maxCatalogBarcodeLength, maxCatalogSalesUnits, normalizeCatalogBarcode, normalizeCatalogName, stockKinds, validCatalogBarcode, validCatalogPrice,
  validCatalogQuantity, type CatalogCategory, type CatalogCategorySave, type CatalogMeasure, type CatalogProduct, type CatalogUnit,
  type CatalogUnits, type StockKind,
} from "@/lib/branch-32-catalog-types"
import {
  branchPhotoTypes, branchPhotoUrl, maxBranchSourceSize, prepareBranchPhoto, uploadBranchPhoto, type SignedBranchPhoto,
} from "../desk-photo"
import { catalogError, catalogPhotoEndpoint, catalogRequest, englishBarcodeKey, enterMovesToNextField } from "./catalog-client"
import s from "./catalog.module.css"
import ProductHero, { heroTitle } from "./product-hero"

type ProductDraft = { kind: "product"; id: string; product?: CatalogProduct; barcode?: string; source?: CatalogProduct }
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

function BarcodeField({ sale, onChange, collapse = false }: {
  sale: CatalogUnit; onChange: (barcode: string) => void; collapse?: boolean
}) {
  const field = <label>บาร์โค้ดหรือ QR ของหน่วยนี้
    <input maxLength={maxCatalogBarcodeLength} value={sale.barcode} autoCapitalize="off" autoComplete="off" spellCheck={false}
      onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); else englishBarcodeKey(event, onChange) }}
      onChange={(event) => onChange(event.target.value)} />
  </label>
  return collapse ? <details className={s.advanced}>
    <summary>แก้ไขบาร์โค้ด {sale.barcode && <code>{catalogBarcodePreview(sale.barcode)}</code>}</summary>
    {field}
  </details> : field
}

export default function CatalogEditor({ categories, draft, wizard, onClose, onCopy, onSaved, onCategorySaved }: {
  categories: CatalogCategory[]
  draft: ProductDraft | TemplateDraft
  wizard: boolean
  onClose: () => void
  onCopy?: (product: CatalogProduct) => void
  onSaved?: (product: CatalogProduct) => void
  onCategorySaved?: (result: CatalogCategorySave) => void
}) {
  const template = draft.kind === "category" ? draft.category : null
  const product = draft.kind === "product" ? draft.product : undefined
  const scanned = draft.kind === "product" ? draft.barcode : undefined
  const source = draft.kind === "product" ? draft.source : undefined
  const [name, setName] = useState(template?.name ?? product?.name ?? source?.name ?? "")
  const [categoryId, setCategoryId] = useState(product?.categoryId ?? source?.categoryId ?? "")
  const [units, setUnits] = useState<CatalogUnits | null>(() => {
    if (!source) return template?.units ?? product?.units ?? null
    return { ...source.units, sales: source.units.sales.map((sale, i) => ({ ...sale, barcode: i === 0 ? scanned ?? "" : "" })) }
  })
  const initialUnits = useRef(units)
  const [step, setStep] = useState<"photo" | "details" | "prices">("photo")
  const [unitEdit, setUnitEdit] = useState<{ index: number; unit: CatalogUnit } | null>(null)
  const [checking, setChecking] = useState(false)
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
  const heading = useRef<HTMLHeadingElement>(null)
  const editingUnit = wizard && unitEdit !== null

  useEffect(() => {
    if (!wizard) return
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [wizard, step, editingUnit])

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
    if (!product && !source) applyCategory(id)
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

  const sameName = !!source && normalizeCatalogName(name) === normalizeCatalogName(source.name)
  const detailsReady = !!(name.trim() && !sameName && units && (template || categoryId) && units.stockUnit.trim() &&
    [units.purchase, ...units.sales].every(({ unit, quantity }) => unit.trim() && validCatalogQuantity(quantity.trim(), units.stockKind)) &&
    (template || units.sales.every(({ barcode }) => !barcode.trim() || validCatalogBarcode(normalizeCatalogBarcode(barcode)))))
  const ready = detailsReady && (template || units!.sales.every(({ price }) => validCatalogPrice(price.trim())))

  function updateSale(index: number, fields: Partial<CatalogUnit>) {
    setUnits((current) => current && { ...current, sales: current.sales.map((row, i) => i === index ? { ...row, ...fields } : row) })
  }

  function moveTo(next: typeof step) {
    setError("")
    setStep(next)
    setUnitEdit(null)
  }

  function goBack() {
    if (editingUnit || step === "prices") moveTo("details")
    else if (step === "details") moveTo("photo")
    else if (source) onClose()
    else {
      const changed = name !== (product?.name ?? "") ||
        categoryId !== (product?.categoryId ?? "") || units !== initialUnits.current || photo || removePhoto
      if (!changed || window.confirm("ออกจากหน้านี้และทิ้งข้อมูลที่ยังไม่ได้บันทึกหรือไม่")) onClose()
    }
  }

  async function checkSales(sales: CatalogUnit[], indices: number[]) {
    const unitNames = sales.map(({ unit }) => unit.trim().toLowerCase())
    if (new Set(unitNames).size !== sales.length) throw Error("ชื่อหน่วยขายซ้ำกัน กรุณาตั้งชื่อให้แยกได้")
    const barcodes = sales.map(({ barcode }) => normalizeCatalogBarcode(barcode))
    const keys = barcodes.filter(Boolean).map((code) => /^\d{12}$/.test(code) ? "0" + code : code)
    if (new Set(keys).size !== keys.length) throw Error("บาร์โค้ดเดียวกันใช้ได้กับหน่วยขายเดียว กรุณาใช้รหัสใหม่")
    await Promise.all(indices.map(async (index) => {
      const barcode = barcodes[index]
      if (!barcode || barcode === scanned) return
      const { product: found } = await catalogRequest<{ product: CatalogProduct | null }>("?" + new URLSearchParams({ barcode }))
      if (found && found.id !== product?.id) throw Error("รหัสของหน่วย “" + sales[index].unit + "” ใช้กับสินค้า “" + found.name + "” แล้ว")
    }))
  }

  async function advance() {
    if (preparing || submitPending.current) return
    if (step === "photo") { moveTo("details"); return }
    if (!units) return
    const sales = [...units.sales]
    if (unitEdit) sales[unitEdit.index] = unitEdit.unit
    submitPending.current = true
    setChecking(true)
    setError("")
    try {
      if (source && !unitEdit) {
        const { nameInUse } = await catalogRequest<{ nameInUse: boolean }>("?" + new URLSearchParams({ name }))
        if (nameInUse) throw Error("ชื่อนี้มีในทะเบียนแล้ว กรุณาแก้ชื่อก่อนกดต่อ")
      }
      await checkSales(sales, unitEdit ? [unitEdit.index] : sales.map((_, i) => i))
      if (unitEdit) {
        setUnits({ ...units, sales })
        setUnitEdit(null)
      } else moveTo("prices")
    } catch (error) {
      setError(catalogError(error))
    } finally {
      submitPending.current = false
      setChecking(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!units || !ready || preparing || submitPending.current) return
    submitPending.current = true
    setSaving(true)
    setError("")
    try {
      if (draft.kind === "category") {
        const result = await catalogRequest<CatalogCategorySave>("", "PATCH", {
          id: draft.category.id, revision: draft.category.revision, name, units,
        })
        onCategorySaved?.(result)
        return
      }
      if (photo && uploaded.current?.file !== photo) {
        uploaded.current = { file: photo, signed: await uploadBranchPhoto(catalogPhotoEndpoint, draft.id, photo, true) }
      }
      const { product: saved } = await catalogRequest<{ product: CatalogProduct }>("", "POST", {
        id: draft.id, revision: product?.revision ?? null, name, categoryId, units,
        categoryRevision: !product ? categories.find((category) => category.id === categoryId)?.revision : undefined,
        uniqueName: !!source,
        photo: photo ? uploaded.current?.signed : removePhoto ? null : undefined,
      })
      onSaved?.(saved)
    } catch (error) {
      setError(catalogError(error))
    } finally {
      submitPending.current = false
      setSaving(false)
    }
  }

  const scannedIndex = units?.sales.findIndex(({ barcode }) => barcode === scanned) ?? -1
  const showDetails = !wizard || step === "details" && !editingUnit
  const showPhoto = !template && (!wizard || step === "photo")
  const unitReady = !unitEdit || !!(units && unitEdit.unit.unit.trim() &&
    validCatalogQuantity(unitEdit.unit.quantity.trim(), units.stockKind) &&
    (!unitEdit.unit.barcode.trim() || validCatalogBarcode(normalizeCatalogBarcode(unitEdit.unit.barcode))))
  const canAdvance = editingUnit ? unitReady : step === "photo" || detailsReady
  const title = wizard
    ? step === "photo" ? "รูปสินค้า" : step === "prices" ? "ราคาขาย" : editingUnit ? "หน่วยขายเพิ่มเติม" : "ข้อมูลสินค้าและหน่วย"
    : template ? "แก้ไขหมวดสินค้า" : product ? "แก้ไขสินค้า" : "สินค้าใหม่"
  const productName = template ? "" : name.trim()
  const previewCode = units ? units.sales.find(({ barcode }) => barcode)?.barcode : scanned
  const stockFields = units && <>
    <div className={s.unitSection + " " + s.stockZone}>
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
    <div className={s.unitSection + " " + s.purchaseZone}>
      <h3>หน่วยซื้อ</h3>
      <MeasureFields measure={units.purchase} stockUnit={units.stockUnit} stockKind={units.stockKind}
        onChange={(purchase) => setUnits({ ...units, purchase })} />
    </div>
  </>
  const barcodePicker = units && scanned && units.sales.length > 1 && (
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
  )

  return (
    <section className={wizard ? s.stepPanel : s.panel} aria-labelledby="catalog-form">
      {wizard && <p className={s.stepLabel}>ขั้นที่ {step === "photo" ? 2 : step === "details" ? 3 : 4} / 4</p>}
      {product && <ProductHero photo={photoUrl}>
        <h2 className={heroTitle} id="catalog-form" ref={heading}>{productName || product.name}</h2>
      </ProductHero>}
      <div className={product ? s.editHeader : undefined}>
        <div className={product ? s.editHeading : s.panelHead}>
          {product ? <p className={s.editLabel}>{title}</p>
            : <h2 className={productName ? s.itemHeading : undefined} id="catalog-form" ref={heading} tabIndex={wizard ? -1 : undefined}>{productName || title}</h2>}
          {source && <button type="button" className={s.outline} onClick={onClose} disabled={saving}>ยกเลิกการเพิ่ม</button>}
          {product ? <button type="submit" className={s.primary} form={inputId + "-form"}
            disabled={!ready || saving || preparing}>{saving ? "กำลังบันทึก…" : "บันทึก"}</button>
            : !wizard && <button type="button" className={s.outline} onClick={onClose} disabled={saving}>{template ? "กลับไปหมวดสินค้า" : "กลับไปสแกน"}</button>}
        </div>
        {product && !ready && <p className={s.muted}>ตรวจชื่อ ประเภท หน่วย และราคาขายให้ครบ</p>}
        {product && error && <p className={s.error} role="alert">{error}</p>}
      </div>
      {productName && !product && <h3 className={s.formStage}>{title}</h3>}
      {previewCode && <p className={s.status}>บาร์โค้ด <code>{catalogBarcodePreview(previewCode)}</code></p>}
      {product && <div className={s.actions}>
        <a className={s.outline} href="#catalog-sale-units">แก้ไขราคาและหน่วย</a>
        <a className={s.outline} href="#catalog-product-photo">แก้ไขรูปสินค้า</a>
        <button type="button" className={s.outline} onClick={() => onCopy?.(product)} disabled={preparing || saving}>เพิ่มสินค้าคล้ายกัน</button>
        <details className={s.internalCode}><summary>รหัส C1</summary><code>{product.code}</code></details>
      </div>}
      {template && <p className={s.muted}>ชื่อหมวดจะแสดงในสินค้าที่เชื่อมอยู่ การแก้หน่วยจะอัปเดตค่าที่ตรงกับหมวดเดิม</p>}
      <form id={inputId + "-form"} className={wizard ? s.stepForm : undefined} onKeyDown={enterMovesToNextField} onSubmit={(event) => {
        if (wizard && step !== "prices") {
          event.preventDefault()
          if (canAdvance) void advance()
        } else void save(event)
      }}>
        <fieldset className={s.editor} disabled={saving || checking}>
          {showDetails && <div className={s.fields + " " + s.infoZone}>
            <label>{template ? "ชื่อหมวดสินค้า" : "ชื่อสินค้า"}<input required maxLength={template ? 60 : 160}
              aria-invalid={sameName || undefined} aria-describedby={sameName ? inputId + "-name-error" : undefined}
              placeholder={template ? undefined : "เช่น น็อตสแตนเลส M6"} value={name} onChange={(event) => setName(event.target.value)} /></label>
            {!template && <label>หมวดสินค้า
              <select aria-label="หมวดสินค้า" required value={categoryId} onChange={(event) => selectCategory(event.target.value)}>
                <option value="" disabled>เลือกหมวด</option>
                {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            </label>}
            {sameName && <p id={inputId + "-name-error"} className={s.error} role="alert">ชื่อนี้ตรงกับสินค้าต้นแบบ กรุณาแก้ชื่อก่อนกดต่อ</p>}
          </div>}
          {showDetails && units && (
            <>
              {wizard ? <details className={s.advanced + " " + s.stockSummary}>
                <summary>หน่วยซื้อและวิธีนับสต็อก <small>{units.purchase.unit} · {units.stockUnit}</small></summary>
                {stockFields}
              </details> : stockFields}
              <div className={s.unitSection} id={product ? "catalog-sale-units" : undefined}>
                <div className={s.panelHead}>
                  <h3>หน่วยขาย</h3>
                  <button type="button" className={s.outline} disabled={units.sales.length >= maxCatalogSalesUnits}
                    onClick={() => {
                      setError("")
                      if (wizard) setUnitEdit({ index: units.sales.length, unit: { ...blankSale } })
                      else setUnits({ ...units, sales: [...units.sales, { ...blankSale, ...(template && { templateId: crypto.randomUUID() }) }] })
                    }}>+ เพิ่มหน่วยขาย</button>
                </div>
                {barcodePicker}
                {units.sales.map((sale, index) => {
                  if (wizard && index > 0) return <button type="button" className={s.unitRow} key={index}
                    data-sale-alternate={index % 2 === 1}
                    onClick={() => { setError(""); setUnitEdit({ index, unit: sale }) }}>
                    <span>{sale.unit} <small>{sale.quantity} {units.stockUnit}</small></span><span>แก้ไข</span>
                  </button>
                  const update = (fields: Partial<CatalogUnit>) => updateSale(index, fields)
                  return <fieldset className={s.saleUnit} key={index} data-sale-alternate={index % 2 === 1}>
                    <legend>{wizard ? "หน่วยขายหลัก" : "หน่วยขาย " + (index + 1)}</legend>
                    <MeasureFields measure={sale} stockUnit={units.stockUnit} stockKind={units.stockKind} onChange={update} />
                    {!template && <div className={s.fields}>
                      {!wizard && <NumberField label="ราคาขาย (บาท)" value={sale.price} onChange={(price) => update({ price })} />}
                      <BarcodeField sale={sale} collapse={!!product} onChange={(barcode) => update({ barcode })} />
                    </div>}
                    {units.sales.length > 1 && <button type="button" className={s.outline}
                      onClick={() => setUnits({ ...units, sales: units.sales.filter((_, i) => i !== index) })}>เอาหน่วยนี้ออก</button>}
                  </fieldset>
                })}
              </div>
            </>
          )}
          {wizard && unitEdit && units && <div className={s.unitSection + " " + s.saleUnit} data-sale-alternate={unitEdit.index % 2 === 1}>
            <MeasureFields measure={unitEdit.unit} stockUnit={units.stockUnit} stockKind={units.stockKind}
              onChange={(measure) => setUnitEdit({ ...unitEdit, unit: { ...unitEdit.unit, ...measure } })} />
            <BarcodeField sale={unitEdit.unit} collapse={!!product && unitEdit.index < units.sales.length}
              onChange={(barcode) => setUnitEdit({ ...unitEdit, unit: { ...unitEdit.unit, barcode } })} />
            {unitEdit.index < units.sales.length && <button type="button" className={s.outline} onClick={() => {
              setUnits({ ...units, sales: units.sales.filter((_, index) => index !== unitEdit.index) })
              setUnitEdit(null)
              setError("")
            }}>เอาหน่วยนี้ออก</button>}
          </div>}
          {wizard && step === "prices" && units && (
            <div className={s.priceList}>
              {units.sales.map((sale, index) => ({ sale, index })).sort((a, b) => Number(b.sale.quantity) - Number(a.sale.quantity))
                .map(({ sale, index }) => <div key={index} className={s.priceRow} data-sale-alternate={index % 2 === 1}>
                  <div><strong>{sale.unit}</strong><small>{sale.quantity} {units.stockUnit} ต่อหน่วย</small></div>
                  <NumberField label={"ราคา" + sale.unit + " (บาท)"} value={sale.price} onChange={(price) => updateSale(index, { price })} />
                </div>)}
            </div>
          )}
          {showPhoto && <section className={(wizard ? s.photoStep : s.unitSection) + " " + s.photoZone}
            id={product ? "catalog-product-photo" : undefined} aria-label="แนบรูปสินค้า">
            {!wizard && <div className={s.panelHead}><h3>รูปสินค้า</h3><small className={s.muted}>ไม่บังคับ</small></div>}
            {wizard && source?.photo && !photo && <figure className={s.referencePhoto}>
              <img src={branchPhotoUrl(catalogPhotoEndpoint, source.id, source.photo.imageId)} className={s.preview} alt="" />
              <figcaption>ภาพอ้างอิงจากสินค้าต้นแบบ</figcaption>
            </figure>}
            <div className={s.photoBlock}>
              {photoUrl && !photoReadError && <img src={photoUrl} className={s.preview} alt="รูปสินค้าที่แนบ" onError={() => setPhotoReadError(true)} />}
              <div>
                <div className={s.actions}>
                  <label className={s.outline}>เลือกไฟล์ภาพ<input className={s.visuallyHidden} type="file" accept={branchPhotoTypes} disabled={preparing}
                    onChange={(event) => { void attach(event.target.files?.[0]); event.target.value = "" }} /></label>
                  <label className={s.outline + " " + s.capture}>ถ่ายรูป<input className={s.visuallyHidden} type="file" accept="image/*" capture="environment" disabled={preparing}
                    onChange={(event) => { void attach(event.target.files?.[0]); event.target.value = "" }} /></label>
                  {(photo || product?.photo && !removePhoto) && <button type="button" disabled={preparing} className={s.outline}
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
        {!product && error && <p className={s.error} role="alert">{error}</p>}
        {product ? <footer className={s.editActions}>
          <button type="button" className={s.outline} onClick={onClose} disabled={saving || preparing}>กลับไปสแกน</button>
        </footer> : wizard ? <footer className={s.stepActions}>
          <button type="button" className={s.outline} disabled={saving || checking || preparing} onClick={goBack}>ย้อนกลับ</button>
          <button type="submit" className={s.primary} disabled={saving || checking || preparing || (step === "prices" ? !ready : !canAdvance)}>
            {saving ? "กำลังบันทึก…" : checking ? "กำลังตรวจรหัส…" : step === "prices" ? "บันทึกสินค้า"
              : editingUnit ? "บันทึกหน่วยขาย" : step === "photo" && !photoUrl ? "ข้ามรูป" : "ขั้นต่อไป"}
          </button>
        </footer> : <footer className={s.savebar}>
          {!ready && <small className={s.muted}>{template ? "กรอกชื่อและหน่วยให้ครบ" : "กรอกชื่อ ประเภท หน่วย และราคาขายให้ครบ"}</small>}
          <button className={s.primary} type="submit" disabled={!ready || saving || preparing}>
            {saving ? "กำลังบันทึก…" : template ? "บันทึกหมวดสินค้า" : "บันทึกสินค้า"}
          </button>
        </footer>}
      </form>
    </section>
  )
}
