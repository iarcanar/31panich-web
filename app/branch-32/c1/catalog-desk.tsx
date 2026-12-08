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
type Editor = { kind: "product"; id: string; product?: CatalogProduct; barcode?: string } | { kind: "category"; category: CatalogCategory }

export default function CatalogDesk() {
  const [data, setData] = useState<CatalogData | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [barcode, setBarcode] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [busy, setBusy] = useState(false)
  const [camera, setCamera] = useState(false)
  const [showCategories, setShowCategories] = useState(false)
  const scanInput = useRef<HTMLInputElement>(null)
  const lookupPending = useRef(false)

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
    if (data && !editor && !showCategories && window.matchMedia("(pointer: fine)").matches) scanInput.current?.focus()
  }, [!!data, editor, showCategories])
  useEffect(() => {
    if (editor) window.scrollTo(0, 0)
  }, [editor])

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
      setEditor(product
        ? { kind: "product", id: product.id, product }
        : { kind: "product", id: crypto.randomUUID(), barcode: key })
      setBarcode("")
    } catch (error) {
      setError(catalogError(error))
    } finally {
      lookupPending.current = false
      setBusy(false)
    }
  }, [])

  const onScan = useCallback((value: string) => {
    setCamera(false)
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

  function finish(product: CatalogProduct) {
    setNotice("บันทึก " + product.name + " แล้ว · " + product.code)
    setEditor(null)
    void load()
  }

  return (
    <main className={s.shell}>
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
            onClose={() => setEditor(null)}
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
            <section className={s.panel} aria-labelledby="catalog-scan">
              <div className={s.panelHead}><h2 id="catalog-scan">สแกนบาร์โค้ด</h2><span className={s.status}>ทะเบียนสินค้า</span></div>
              <form className={s.scan} onSubmit={(event) => { event.preventDefault(); void openLookup(barcode) }}>
                <input ref={scanInput} aria-label="บาร์โค้ดหรือรหัส C1" placeholder="ยิงสแกน หรือพิมพ์ตัวเลข"
                  type="text" enterKeyHint="search" autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={maxCatalogBarcodeLength}
                  value={barcode} onChange={(event) => setBarcode(event.target.value)} />
                <button type="submit" className={s.primary} disabled={busy || !barcode.trim()}>{busy ? "กำลังโหลด…" : "ตรวจบาร์โค้ด"}</button>
              </form>
              <div className={s.actions}>
                <button type="button" className={s.outline} disabled={busy || camera} onClick={() => setCamera(true)}>ใช้กล้องสแกนบาร์โค้ด / QR</button>
                <button type="button" className={s.textButton} disabled={busy} onClick={() => {
                  setNotice(""); setError(""); setCamera(false); setBarcode("")
                  setEditor({ kind: "product", id: crypto.randomUUID() })
                }}>เพิ่มสินค้าที่ไม่มีบาร์โค้ด</button>
              </div>
              {camera && <CatalogCamera onScan={onScan} onClose={() => setCamera(false)} />}
            </section>
            <section className={s.panel} aria-labelledby="catalog-recent">
              <div className={s.panelHead}>
                <h2 id="catalog-recent">สินค้าที่บันทึกแล้ว</h2>
                <button type="button" className={s.textButton} aria-expanded={showCategories} onClick={() => setShowCategories(!showCategories)}>แม่แบบประเภทสินค้า</button>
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
                  <li key={product.id}><button type="button" disabled={busy} onClick={() => void openLookup(product.id, true)}>
                    <span><strong>{product.name}</strong><small>{data.categories.find(({ id }) => id === product.categoryId)?.name}</small></span>
                    <code>{product.code}</code>
                  </button></li>
                ))}
              </ul>
              {data.nextOffset !== null && <button type="button" className={s.outline} disabled={busy} onClick={() => void more()}>ดูเพิ่ม</button>}
            </section>
          </>
        )}
      </div>
    </main>
  )
}
