"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { maxCatalogBarcodeLength, normalizeCatalogBarcode, validCatalogBarcode, type CatalogPage } from "@/lib/branch-32-catalog-types"
import { stockCountTotal, stockCountUnits, type StockCountInput, type StockMovement, type StockSnapshot } from "@/lib/branch-32-stock-types"
import brandMark from "../brand-mark.webp"
import CatalogCamera from "../c1/catalog-camera"
import { catalogError, catalogPhotoEndpoint, catalogRequest, englishBarcodeKey, selectForNextScan, useScannerCapture } from "../c1/catalog-client"
import ProductHero, { heroTitle } from "../c1/product-hero"
import { branchPhotoUrl } from "../desk-photo"
import s from "../c1/catalog.module.css"
import stock from "./stock.module.css"

const stockDate = new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" })
const priceFormat = new Intl.NumberFormat("th-TH", { maximumFractionDigits: 2 })

async function stockRequest<T>(params: Record<string, string>, body?: StockCountInput): Promise<T> {
  const response = await fetch("/api/branch-32/stock?" + new URLSearchParams(params), {
    cache: "no-store",
    ...(body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")
  return result
}

export default function StockDesk() {
  const [barcode, setBarcode] = useState("")
  const [camera, setCamera] = useState(false)
  const [products, setProducts] = useState<CatalogPage | null>(null)
  const [snapshot, setSnapshot] = useState<StockSnapshot | null>(null)
  const [scannedUnitBarcode, setScannedUnitBarcode] = useState("")
  const [counting, setCounting] = useState(false)
  const [unitKey, setUnitKey] = useState("base")
  const [count, setCount] = useState("")
  const [reason, setReason] = useState("")
  const [review, setReview] = useState<{ request: StockCountInput; after: string; unit: string } | null>(null)
  const [stale, setStale] = useState(false)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const productHeading = useRef<HTMLHeadingElement>(null)
  const countHeading = useRef<HTMLHeadingElement>(null)
  const scanInput = useRef<HTMLInputElement>(null)
  const reviewing = !!review

  useEffect(() => {
    (counting ? countHeading : productHeading).current?.focus()
  }, [snapshot?.product.id, counting, reviewing])

  const run = useCallback(async (action: () => Promise<void>) => {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError("")
    try {
      await action()
    } catch (error) {
      setError(catalogError(error))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }, [])

  const open = useCallback((params: Record<string, string>, reload = false) => run(async () => {
    const data = await stockRequest<StockSnapshot>(params)
    setSnapshot(data)
    if (!reload) {
      const scanned = data.product.units.sales.find((_, index) => data.matchedUnitKey === "sale:" + index)
      setScannedUnitBarcode(scanned?.barcode ?? "")
    }
    setCounting(false)
    setCount("")
    setReason("")
    setReview(null)
    setNotice("")
    setStale(false)
    setCamera(false)
    window.scrollTo(0, 0)
  }), [run])

  const lookup = useCallback((value: string) => {
    const code = normalizeCatalogBarcode(value)
    if (!validCatalogBarcode(code)) {
      setError("กรุณาพิมพ์หรือสแกนบาร์โค้ดที่ถูกต้อง")
      selectForNextScan(scanInput.current)
      return
    }
    void open({ barcode: code })
  }, [open])

  const onScan = useCallback((value: string) => {
    setCamera(false)
    setBarcode(value)
    lookup(value)
  }, [lookup])
  // Scanning while a product is shown (or still loading) goes straight to the next lookup; only an open
  // count is protected, so a stray scan cannot throw away numbers being entered.
  useScannerCapture(scanInput, !counting, setBarcode, () => {
    setCamera(false)
    setSnapshot(null)
    setNotice("")
    setError("")
  })

  function loadProducts(offset: number) {
    setCamera(false)
    return run(async () => {
      const page = await catalogRequest<CatalogPage>("?offset=" + offset)
      setProducts((known) => ({ ...page, products: offset && known
        ? [...known.products, ...page.products.filter((row) => !known.products.some((entry) => entry.id === row.id))]
        : page.products }))
    })
  }

  const units = snapshot ? stockCountUnits(snapshot.product) : []
  const sales = snapshot?.product.units.sales ?? []
  const scannedIndex = scannedUnitBarcode ? sales.findIndex(({ barcode }) => barcode === scannedUnitBarcode) : -1
  const mainSale = sales[scannedIndex] ?? sales.find(({ unit, quantity }) => (
    unit === snapshot?.product.units.stockUnit && Number(quantity) === 1
  )) ?? sales[0]
  const otherSales = sales.filter((sale) => sale !== mainSale)

  function beginCount() {
    setUnitKey(scannedIndex >= 0 ? "sale:" + scannedIndex : "base")
    setCounting(true)
    setNotice("")
    setError("")
  }

  function cancelCount() {
    setCounting(false)
    setCount("")
    setReason("")
    setReview(null)
    setError("")
  }

  function reviewCount() {
    if (!snapshot) return
    const unit = units.find(({ key }) => key === unitKey)
    const after = unit && stockCountTotal(count.trim(), unit.factor, snapshot.product.units.stockKind)
    if (!unit || after == null) {
      setError("กรุณากรอกจำนวนที่แปลงเป็นหน่วยสต็อกได้ ของที่นับเป็นชิ้นต้องได้จำนวนเต็ม")
      return
    }
    if (snapshot.position && !reason.trim()) {
      setError("กรุณาระบุเหตุผลการนับใหม่")
      return
    }
    setError("")
    setNotice("")
    setReview({ after, unit: unit.unit, request: {
      productId: snapshot.product.id, productRevision: snapshot.product.revision,
      stockRevision: snapshot.position?.revision ?? null, requestId: crypto.randomUUID(),
      unitKey, count: count.trim(), reason: reason.trim(),
    } })
  }

  function confirm() {
    if (!review) return
    return run(async () => {
      const { movement } = await stockRequest<{ movement: StockMovement }>({}, review.request)
      cancelCount()
      setNotice("บันทึกยอดนับ " + movement.after + " " + movement.stockUnit + " แล้ว")
      setStale(true)
      try {
        setSnapshot(await stockRequest<StockSnapshot>({ id: movement.productId }))
        setStale(false)
      } catch {
        setError("โหลดสต็อกล่าสุดไม่สำเร็จ กดโหลดล่าสุดก่อนนับครั้งต่อไป")
      }
    })
  }

  function moreHistory() {
    if (!snapshot || snapshot.nextOffset == null) return
    const offset = snapshot.nextOffset
    return run(async () => {
      const page = await stockRequest<StockSnapshot>({ id: snapshot.product.id, offset: String(offset) })
      if (page.position?.revision !== snapshot.position?.revision || page.product.revision !== snapshot.product.revision) {
        setSnapshot(await stockRequest<StockSnapshot>({ id: snapshot.product.id }))
        setNotice("ข้อมูลเปลี่ยนแล้ว ระบบโหลดรายการล่าสุดให้แล้ว")
        return
      }
      setSnapshot({ ...snapshot, movements: [...snapshot.movements, ...page.movements], nextOffset: page.nextOffset })
    })
  }

  function changeProduct() {
    cancelCount()
    setSnapshot(null)
    setBarcode("")
    setNotice("")
    window.scrollTo(0, 0)
  }

  return (
    <main className={s.shell}>
      <div className={s.wrap}>
        <header className={s.top}>
          <Link href="/branch-32" className={s.brand}><Image src={brandMark} width={34} height={34} alt="" unoptimized />32พานิช</Link>
          <Link href="/branch-32/c1" className={s.back}>ทะเบียนสินค้า C1</Link>
        </header>
        <div className={s.title}><span>C2</span><h1>เช็กราคาและสต็อก</h1></div>
        {notice && <p className={s.notice} role="status">{notice}</p>}
        {error && !snapshot && <p className={s.error} role="alert">{error}</p>}
        {!snapshot && <>
          <section className={s.panel} aria-labelledby="stock-lookup">
            <h2 id="stock-lookup">ค้นหาสินค้า</h2>
            <form className={s.scan} onSubmit={(event) => { event.preventDefault(); lookup(barcode) }}>
              <input ref={scanInput} type="text" aria-label="บาร์โค้ดหรือรหัส C1" placeholder="ยิงสแกน หรือพิมพ์รหัส" enterKeyHint="search"
                autoComplete="off" autoCapitalize="off" spellCheck={false} maxLength={maxCatalogBarcodeLength}
                disabled={busy} value={barcode} onKeyDown={(event) => englishBarcodeKey(event, setBarcode)}
                onChange={(event) => setBarcode(event.target.value)} />
              <button className={s.primary} type="submit" disabled={busy || !barcode.trim()}>{busy ? "กำลังค้นหา…" : "ค้นหาสินค้า"}</button>
            </form>
            <div className={s.actions}>
              <button className={s.outline} type="button" disabled={busy || camera} onClick={() => { setError(""); setCamera(true) }}>ใช้กล้องสแกน</button>
              <button className={s.outline} type="button" disabled={busy} onClick={() => products ? setProducts(null) : void loadProducts(0)}>
                {products ? "ซ่อนรายการสินค้า" : "เลือกจากรายการสินค้า"}
              </button>
            </div>
            {camera && <CatalogCamera onScan={onScan} onClose={() => setCamera(false)} />}
          </section>
          {products && <section className={s.panel} aria-labelledby="stock-products">
            <h2 id="stock-products">สินค้าที่บันทึกแล้ว</h2>
            {!products.products.length && <p className={s.muted}>เพิ่มสินค้าใน C1 ก่อนตรวจสต็อก</p>}
            <ul className={s.products}>
              {products.products.map((product) => <li key={product.id}>
                <button type="button" disabled={busy} onClick={() => void open({ id: product.id })}>
                  <span className={s.productInfo}><strong>{product.name}</strong>
                    {product.barcodePreview && <small>บาร์โค้ด {product.barcodePreview}</small>}
                  </span>
                </button>
              </li>)}
            </ul>
            {products.nextOffset != null && <button className={s.outline} type="button" disabled={busy}
              onClick={() => void loadProducts(products.nextOffset!)}>ดูสินค้าเพิ่ม</button>}
          </section>}
        </>}
        {snapshot && <>
          <section className={s.panel} aria-labelledby="stock-product">
            <ProductHero photo={snapshot.product.photo && branchPhotoUrl(catalogPhotoEndpoint, snapshot.product.id, snapshot.product.photo.imageId)}>
              <h2 className={heroTitle} id="stock-product" ref={productHeading} tabIndex={-1}>{snapshot.product.name}</h2>
            </ProductHero>
            <dl className={stock.overview}>
              <div className={stock.tile + " " + s.stockZone}>
                <dt>{stale ? "ยอดก่อนบันทึก" : "ยอดนับล่าสุด"}</dt>
                <dd className={stock.balance}>{snapshot.position ? snapshot.position.quantity + " " + snapshot.position.stockUnit : "ยังไม่ตั้งยอด"}</dd>
                {snapshot.position && <dd className={s.muted}>นับเมื่อ {stockDate.format(new Date(snapshot.position.updatedAt))}</dd>}
              </div>
              {mainSale && <div className={stock.tile + " " + s.infoZone}>
                <dt>ราคาขายต่อ{mainSale.unit}</dt>
                <dd className={stock.balance}>{priceFormat.format(Number(mainSale.price))} <small>บาท</small></dd>
                {scannedIndex >= 0 && <dd className={s.muted}>หน่วยที่สแกน</dd>}
              </div>}
            </dl>
            {!!otherSales.length && <details className={stock.priceList} key={snapshot.product.id}>
              <summary>ดูราคาหน่วยอื่น</summary>
              <dl>{otherSales.map((sale) => <div key={sale.unit}>
                <dt>ราคาขายต่อ{sale.unit}</dt><dd>{priceFormat.format(Number(sale.price))} บาท</dd>
              </div>)}</dl>
            </details>}
            <div className={s.actions}>
              {!counting && <button className={s.primary} type="button" disabled={busy || stale} onClick={beginCount}>นับสต็อก</button>}
              <button className={s.outline} type="button" disabled={busy} onClick={changeProduct}>เปลี่ยนสินค้า</button>
              <button className={s.outline} type="button" disabled={busy} onClick={() => void open({ id: snapshot.product.id }, true)}>โหลดล่าสุด</button>
            </div>
          </section>
          {counting && !stale && <section className={s.panel} aria-labelledby="stock-count">
            <h2 id="stock-count" tabIndex={-1} ref={countHeading}>{review ? "ตรวจยอดก่อนบันทึก" : snapshot.position ? "บันทึกยอดนับใหม่" : "ตั้งยอดสต็อกครั้งแรก"}</h2>
            {review ? <>
              <dl className={stock.preview}>
                <div><dt>นับได้</dt><dd>{review.request.count} {review.unit}</dd></div>
                <div><dt>ยอดก่อนนับ</dt><dd>{snapshot.position ? snapshot.position.quantity + " " + snapshot.position.stockUnit : "ยังไม่ตั้งยอด"}</dd></div>
                <div><dt>ยอดหลังบันทึก</dt><dd><strong>{review.after} {snapshot.product.units.stockUnit}</strong></dd></div>
              </dl>
              {review.request.reason && <p className={s.muted}>{review.request.reason}</p>}
              {error && <p className={s.error} role="alert">{error}</p>}
              <div className={s.actions}>
                <button className={s.primary} type="button" disabled={busy} onClick={() => void confirm()}>ยืนยันและบันทึก</button>
                <button className={s.outline} type="button" disabled={busy} onClick={() => { setReview(null); setError("") }}>แก้ยอดนับ</button>
              </div>
            </> : <form className={s.editor} onSubmit={(event) => { event.preventDefault(); reviewCount() }}>
              <div className={s.fields}>
                <label>หน่วยที่นับ<select value={unitKey} disabled={busy} onChange={(event) => setUnitKey(event.target.value)}>
                  {units.map((unit) => <option key={unit.key} value={unit.key}>{unit.unit} · {unit.kind}
                    {unit.key !== "base" ? ` (${unit.factor} ${snapshot.product.units.stockUnit})` : ""}</option>)}
                </select></label>
                <label>จำนวนที่นับได้<input value={count} inputMode="decimal" maxLength={15} disabled={busy} required
                  onChange={(event) => setCount(event.target.value)} /></label>
              </div>
              {snapshot.position && <label>เหตุผลที่นับใหม่<input value={reason} maxLength={160} disabled={busy} required
                placeholder="เช่น ตรวจนับปลายวัน" onChange={(event) => setReason(event.target.value)} /></label>}
              {error && <p className={s.error} role="alert">{error}</p>}
              <div className={s.actions}>
                <button className={s.primary} type="submit" disabled={busy || !count.trim()}>ตรวจยอดก่อนบันทึก</button>
                <button className={s.outline} type="button" disabled={busy} onClick={cancelCount}>ยกเลิกการนับ</button>
              </div>
            </form>}
          </section>}
          {!counting && error && <p className={s.error} role="alert">{error}</p>}
          {!counting && !stale && <section className={s.panel} aria-labelledby="stock-history">
            <h2 id="stock-history">ประวัติยอดนับ</h2>
            {!snapshot.movements.length && <p className={s.muted}>ประวัติจะแสดงหลังบันทึกยอดครั้งแรก</p>}
            {!!snapshot.movements.length && <ul className={stock.history}>
              {snapshot.movements.map((movement) => <li key={movement.id}>
                <strong>{movement.before ?? "ยังไม่ตั้งยอด"} → {movement.after} {movement.stockUnit}</strong>
                <div>{movement.reason} · นับ {movement.count} {movement.countUnit}</div>
                <small>{movement.actorName} · {stockDate.format(new Date(movement.recordedAt))}</small>
              </li>)}
            </ul>}
            {snapshot.nextOffset != null && <button className={s.outline} type="button" disabled={busy}
              onClick={() => void moreHistory()}>ดูประวัติเพิ่ม</button>}
          </section>}
        </>}
      </div>
    </main>
  )
}
