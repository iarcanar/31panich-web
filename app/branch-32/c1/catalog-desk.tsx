"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import {
  maxCatalogBarcodeLength, normalizeCatalogBarcode, validCatalogBarcode, type CatalogCategory, type CatalogPage, type CatalogProduct,
} from "@/lib/branch-32-catalog-types"
import brandMark from "../brand-mark.webp"
import CatalogCamera from "./catalog-camera"
import { catalogError, catalogRequest } from "./catalog-client"
import CatalogEditor from "./catalog-editor"
import s from "./catalog.module.css"

type CatalogData = CatalogPage & { categories: CatalogCategory[] }
type Editor = { kind: "product"; id: string; product?: CatalogProduct; barcode?: string; source?: CatalogProduct } | { kind: "category"; category: CatalogCategory }

export default function CatalogDesk() {
  const [data, setData] = useState<CatalogData | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [barcode, setBarcode] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [camera, setCamera] = useState(false)
  const [mobile, setMobile] = useState(false)
  const [copySource, setCopySource] = useState<CatalogProduct | null>(null)
  const [mobileView, setMobileView] = useState<"choose" | "typing" | "camera" | "products">("choose")
  const [showCategories, setShowCategories] = useState(false)
  const scanInput = useRef<HTMLInputElement>(null)
  const lookupPending = useRef(false)
  const guidedEntry = mobile || !!copySource

  async function load() {
    setError("")
    try {
      setData(await catalogRequest<CatalogData>())
    } catch (error) {
      setError(catalogError(error))
    }
  }

  useEffect(() => { void load() }, [])
  useEffect(() => {
    const query = window.matchMedia("(max-width: 47.99rem)")
    const update = () => setMobile(query.matches)
    update()
    query.addEventListener("change", update)
    return () => query.removeEventListener("change", update)
  }, [])
  useEffect(() => {
    if (data && !editor && (guidedEntry ? mobileView === "typing" : !showCategories && window.matchMedia("(pointer: fine)").matches)) {
      scanInput.current?.focus({ preventScroll: true })
    }
  }, [!!data, editor, guidedEntry, mobileView, showCategories])
  useEffect(() => { window.scrollTo(0, 0) }, [editor, mobileView])

  const openLookup = useCallback(async (value: string, byId = false) => {
    if (lookupPending.current) return
    const key = byId ? value : normalizeCatalogBarcode(value)
    if (!byId && !validCatalogBarcode(key)) {
      setError("กรุณากรอกหรือสแกนบาร์โค้ดที่ถูกต้อง")
      return
    }
    lookupPending.current = true
    setBusy(true)
    setError("")
    setNotice("")
    try {
      const query = "?" + new URLSearchParams({ [byId ? "id" : "barcode"]: key })
      const { product } = await catalogRequest<{ product: CatalogProduct | null }>(query)
      if (product && copySource) {
        setError("รหัสนี้ใช้กับสินค้า “" + product.name + "” แล้ว กรุณาใช้รหัสใหม่")
        return
      }
      setEditor(product
        ? { kind: "product", id: product.id, product }
        : { kind: "product", id: crypto.randomUUID(), barcode: key, source: copySource ?? undefined })
      setBarcode("")
    } catch (error) {
      setError(catalogError(error))
    } finally {
      lookupPending.current = false
      setBusy(false)
    }
  }, [copySource])

  const onScan = useCallback((value: string) => {
    setCamera(false)
    setMobileView("typing")
    setBarcode(value)
    void openLookup(value)
  }, [openLookup])

  async function more() {
    if (busy || data?.nextOffset == null) return
    setBusy(true)
    setError("")
    try {
      const page = await catalogRequest<CatalogPage>("?offset=" + data.nextOffset)
      setData({ ...data, ...page, products: [...data.products, ...page.products.filter((row) => !data.products.some((existing) => existing.id === row.id))] })
    } catch (error) {
      setError(catalogError(error))
    } finally {
      setBusy(false)
    }
  }

  function discardCopy() {
    setEditor(null)
    setCopySource(null)
    setBarcode("")
    setError("")
    setCamera(false)
    setMobileView("choose")
  }

  function finish(product: CatalogProduct) {
    setNotice("บันทึก " + product.name + " แล้ว")
    setEditor(null)
    setCopySource(null)
    setMobileView("choose")
    void load()
  }

  return (
    <main className={s.shell} data-mobile={mobile}>
      <div className={s.wrap}>
        <header className={s.top}>
          <Link href="/branch-32" className={s.brand}>
            <Image src={brandMark} width={34} height={34} alt="" unoptimized />32พานิช
          </Link>
          <Link href="/branch-32" className={s.back}>กลับโต๊ะรับบิล</Link>
        </header>
        <div className={s.title}>
          <span>C1</span>
          <h1>เพิ่มข้อมูลสินค้า</h1>
        </div>
        {error && <p className={s.error} role="alert">{error}</p>}
        {!data && <section className={s.panel}>
          {error ? <button type="button" className={s.outline} onClick={() => void load()}>ลองอีกครั้ง</button> : <p role="status">กำลังโหลดข้อมูล…</p>}
        </section>}
        {data && editor && (
          <CatalogEditor key={editor.kind === "product" ? editor.id : editor.category.id}
            categories={data.categories}
            draft={editor}
            wizard={guidedEntry && editor.kind === "product" && !editor.product}
            onClose={copySource ? discardCopy : () => setEditor(null)}
            onCopy={(product) => {
              setCopySource(product); setEditor(null); setBarcode(""); setError(""); setNotice("")
              setCamera(false); setMobileView("choose")
            }}
            onSaved={finish}
            onCategorySaved={(category) => {
              setData({ ...data, categories: data.categories.map((item) => item.id === category.id ? category : item) })
              setNotice("บันทึกแม่แบบ " + category.name + " แล้ว")
              setEditor(null)
            }}
          />
        )}
        {data && !editor && (
          <>
            {notice && <p className={s.notice} role="status">{notice}</p>}
            {(!guidedEntry || mobileView !== "products") && <section className={guidedEntry ? s.stepPanel : s.panel} aria-labelledby="catalog-scan">
              {guidedEntry && <p className={s.stepLabel}>ขั้นที่ 1 / 4</p>}
              <div className={s.panelHead}>
                <h2 className={copySource ? s.itemHeading : undefined} id="catalog-scan">
                  {copySource?.name ?? (guidedEntry ? "บาร์โค้ดสินค้า" : "สแกนบาร์โค้ด")}
                </h2>
                {guidedEntry && mobileView !== "choose" && <button type="button" className={s.outline}
                  disabled={busy} onClick={() => { setMobileView("choose"); setCamera(false); setError("") }}>ย้อนกลับ</button>}
              </div>
              {copySource && <p className={s.muted}>เพิ่มสินค้าคล้ายกัน · ใช้บาร์โค้ดใหม่</p>}
              {(!guidedEntry || mobileView === "typing") && <form className={s.scan} onSubmit={(event) => { event.preventDefault(); void openLookup(barcode) }}>
                <input ref={scanInput} aria-label="บาร์โค้ดหรือรหัส C1" placeholder="ยิงสแกน หรือพิมพ์ตัวเลข"
                  type="text" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={maxCatalogBarcodeLength}
                  value={barcode} onChange={(event) => setBarcode(event.target.value)} />
                <button type="submit" className={s.primary} disabled={busy || !barcode.trim()}>{busy ? "กำลังโหลด…" : "ตรวจบาร์โค้ด"}</button>
              </form>}
              {(!guidedEntry || mobileView === "choose") && <div className={guidedEntry ? s.choices : s.actions}>
                <button type="button" className={guidedEntry ? s.primary : s.outline} disabled={busy || camera} onClick={() => {
                  setError(""); setMobileView("camera"); setCamera(true)
                }}>ใช้กล้องสแกนบาร์โค้ด / QR</button>
                {guidedEntry && <button type="button" className={s.outline} onClick={() => { setError(""); setMobileView("typing") }}>พิมพ์รหัสหรือใช้เครื่องยิง</button>}
                <button type="button" className={s.outline} disabled={busy} onClick={() => {
                  setNotice(""); setError(""); setCamera(false); setBarcode("")
                  setEditor({ kind: "product", id: crypto.randomUUID(), source: copySource ?? undefined })
                }}>เพิ่มสินค้าที่ไม่มีบาร์โค้ด</button>
              </div>}
              {camera && <CatalogCamera onScan={onScan} onClose={() => { setCamera(false); setMobileView("choose") }} />}
              {(copySource || mobile && mobileView === "choose") && <button type="button" className={s.registryLink + " " + s.outline}
                disabled={busy} onClick={copySource ? discardCopy : () => { setError(""); setMobileView("products") }}>
                {copySource ? "ยกเลิกการเพิ่ม" : "แก้ไขสินค้า"}
              </button>}
            </section>}
            {(!guidedEntry || mobileView === "products") && <section className={mobile ? s.stepPanel : s.panel} aria-labelledby="catalog-recent">
              <div className={s.panelHead}>
                <h2 id="catalog-recent">สินค้าที่บันทึกแล้ว</h2>
                {mobile && <button type="button" className={s.outline} disabled={busy}
                  onClick={() => { setError(""); setMobileView("choose") }}>กลับไปสแกน</button>}
                <button type="button" className={s.outline} aria-expanded={showCategories} onClick={() => setShowCategories(!showCategories)}>แม่แบบประเภทสินค้า</button>
              </div>
              {showCategories && (
                <div className={s.templates}>
                  {data.categories.map((category) => <button type="button" key={category.id} className={s.outline} onClick={() => {
                    setNotice(""); setError(""); setCamera(false)
                    setEditor({ kind: "category", category })
                  }}>{category.name}</button>)}
                </div>
              )}
              {!data.products.length && <p className={s.muted}>เมื่อบันทึกสินค้าแล้ว รายการจะปรากฏที่นี่</p>}
              <ul className={s.products}>
                {data.products.map((product) => (
                  <li key={product.id}>
                    <button type="button" disabled={busy} aria-label={"แก้ไขสินค้า " + product.name}
                      onClick={() => void openLookup(product.id, true)}>
                      <span className={s.productInfo}>
                        <strong>{product.name}</strong>
                        <small>{data.categories.find(({ id }) => id === product.categoryId)?.name}</small>
                        {product.barcodePreview && <small>บาร์โค้ด <code>{product.barcodePreview}</code></small>}
                      </span>
                      <span className={s.editAction} aria-hidden="true">แก้ไขสินค้า</span>
                    </button>
                  </li>
                ))}
              </ul>
              {data.nextOffset !== null && <button type="button" className={s.outline} disabled={busy} onClick={() => void more()}>ดูเพิ่ม</button>}
            </section>}
          </>
        )}
      </div>
    </main>
  )
}
