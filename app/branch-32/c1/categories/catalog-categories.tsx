"use client"

import { useEffect, useState } from "react"
import Image from "next/image"
import Link from "next/link"
import { stockKinds, type CatalogCategory, type CatalogCategorySave } from "@/lib/branch-32-catalog-types"
import brandMark from "../../brand-mark.webp"
import { catalogError, catalogRequest } from "../catalog-client"
import CatalogEditor from "../catalog-editor"
import s from "../catalog.module.css"

export default function CatalogCategories() {
  const [categories, setCategories] = useState<CatalogCategory[] | null>(null)
  const [selected, setSelected] = useState<CatalogCategory | null>(null)
  const [notice, setNotice] = useState<CatalogCategorySave | null>(null)
  const [error, setError] = useState("")

  async function load() {
    setError("")
    try {
      const { categories } = await catalogRequest<{ categories: CatalogCategory[] }>("?categories=1")
      setCategories(categories)
    } catch (error) {
      setError(catalogError(error))
    }
  }

  useEffect(() => { void load() }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [selected])

  return (
    <main className={s.shell}>
      <div className={s.wrap}>
        <header className={s.top}>
          <Link href="/branch-32" className={s.brand}>
            <Image src={brandMark} width={34} height={34} alt="" unoptimized />32พานิช
          </Link>
          <Link href="/branch-32/c1" className={s.back}>กลับไป C1</Link>
        </header>
        <div className={s.title}><span>C1</span><h1>หมวดสินค้า</h1></div>
        {error && <p className={s.error} role="alert">{error}</p>}
        {!categories && <section className={s.panel}>
          {error ? <button type="button" className={s.outline} onClick={() => void load()}>ลองอีกครั้ง</button>
            : <p role="status">กำลังโหลดหมวดสินค้า…</p>}
        </section>}
        {categories && selected && <CatalogEditor key={selected.id} categories={categories} wizard={false}
          draft={{ kind: "category", category: selected }} onClose={() => { setSelected(null); void load() }}
          onCategorySaved={(result) => {
            setCategories((current) => current?.map((category) => category.id === result.category.id ? result.category : category) ?? null)
            setNotice(result)
            setSelected(null)
          }} />}
        {categories && !selected && (
          <section className={s.panel} aria-labelledby="category-list">
            <h2 id="category-list">ชื่อหมวดและหน่วยสินค้า</h2>
            <p className={s.muted}>หน่วยที่ตรงกับหมวดเดิมจะอัปเดตตามหมวด พร้อมเก็บราคา บาร์โค้ด และหน่วยที่ตั้งเฉพาะสินค้า</p>
            <p className={s.muted}>การเพิ่มหรือนำหน่วยขายออกจากหมวดมีผลกับสินค้าใหม่ ส่วนหน่วยที่สินค้าเดิมใช้อยู่จะยังเปิดแก้ไขได้ที่ตัวสินค้า</p>
            {notice && <div className={s.notice} role="status">
              <strong>บันทึก {notice.category.name} แล้ว</strong>
              <p>สินค้าที่เชื่อม {notice.linkedProducts} รายการ · อัปเดตหน่วย {notice.updatedProducts} รายการ</p>
            </div>}
            <ul className={s.products}>
              {categories.map((category) => (
                <li key={category.id}>
                  <button type="button" aria-label={"แก้ไขหมวด " + category.name} onClick={() => { setNotice(null); setSelected(category) }}>
                    <span className={s.productInfo}>
                      <strong>{category.name}</strong>
                      <small>{stockKinds[category.units.stockKind]} · {category.units.stockUnit}</small>
                    </span>
                    <span className={s.editAction} aria-hidden="true">แก้ไขหมวด</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}
