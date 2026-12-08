"use client"

import { useEffect, useRef, useState, type UIEvent } from "react"
import type { CheckoutCloseout } from "@/lib/branch-32-checkout-types"
import { groupDigits } from "./checkout-math"
import ConfirmDelete from "./confirm-delete"
import styles from "./checkout-calculator.module.css"

export type CheckoutHistoryEntry = CheckoutCloseout & { customerNumber: number }

const historyDate = new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" })

export default function CheckoutHistory({ history, onRemove }: {
  history: CheckoutHistoryEntry[]
  onRemove: (id?: string) => void
}) {
  const [selectedId, setSelectedId] = useState("")
  const selected = history.find((row) => row.id === selectedId)
  const detailHeading = useRef<HTMLHeadingElement>(null)
  const previousRow = useRef<HTMLButtonElement>(null)
  const thumb = useRef<HTMLSpanElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(null)

  useEffect(() => {
    if (selected) detailHeading.current?.focus({ preventScroll: true })
    else previousRow.current?.focus({ preventScroll: true })
  }, [selected])

  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
  }, [])

  function hideThumb() {
    if (hideTimer.current) clearTimeout(hideTimer.current)
    thumb.current?.removeAttribute("data-scrolling")
  }

  function showThumb(event: UIEvent<HTMLOListElement>) {
    const { scrollTop, scrollHeight, clientHeight } = event.currentTarget
    const indicator = thumb.current
    if (!indicator || scrollHeight <= clientHeight) return
    const height = Math.max(14, clientHeight * clientHeight / scrollHeight)
    const position = Math.max(0, Math.min(1, scrollTop / (scrollHeight - clientHeight)))
    indicator.style.height = height + "px"
    indicator.style.transform = `translateY(${position * (clientHeight - height)}px)`
    indicator.setAttribute("data-scrolling", "true")
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(hideThumb, 110)
  }

  return (
    <>
      <div hidden={!!selected}>
        <div className={styles.historyHead}>
          <h3>ประวัติปิดยอด</h3>
          <ConfirmDelete className={styles.historyClear} label="ล้างทั้งหมด" confirmation="ยืนยันล้าง"
            disabled={!history.length} onConfirm={() => {
              hideThumb()
              onRemove()
            }} />
        </div>
        {history.length ? (
          <div className={styles.historyListFrame}>
            <ol className={styles.historyList} aria-label="รายการยอดบิล" tabIndex={0}
              onScroll={showThumb} onScrollEnd={hideThumb}>
              {history.map((row) => (
                <li key={row.id}>
                  <button type="button" className={styles.historyEntry} onClick={(event) => {
                    previousRow.current = event.currentTarget
                    hideThumb()
                    setSelectedId(row.id)
                  }}>
                    <span>ยอดบิล {row.customerNumber}</span>
                    <time dateTime={row.closedAt}>{historyDate.format(new Date(row.closedAt))}</time>
                    <span className={styles.historyChevron} aria-hidden="true" />
                  </button>
                  <button type="button" className={styles.historyRemove} aria-label={`ลบยอดบิล ${row.customerNumber}`}
                    onClick={() => {
                      hideThumb()
                      onRemove(row.id)
                    }}>ลบ</button>
                </li>
              ))}
            </ol>
            <span ref={thumb} className={styles.historyThumb} aria-hidden="true" />
          </div>
        ) : <p>ยังไม่มีประวัติปิดยอดในเครื่องนี้</p>}
      </div>
      {selected && (
        <div className={styles.historyDetail}>
          <button type="button" className={styles.historyBack} onClick={() => setSelectedId("")}>‹ รายการยอดบิล</button>
          <h3 ref={detailHeading} tabIndex={-1}>ยอดบิล {selected.customerNumber}</h3>
          <time dateTime={selected.closedAt}>{historyDate.format(new Date(selected.closedAt))}</time>
          {selected.amounts ? (
            <ol className={styles.historyAmounts} aria-label="ยอดแยกแต่ละรายการ" tabIndex={0}>
              {selected.amounts.map((amount, index) => (
                <li key={index}><span>รายการที่ {index + 1}</span><strong>{groupDigits(amount)} บาท</strong></li>
              ))}
            </ol>
          ) : <p className={styles.historyLegacy}>ยอดนี้บันทึกไว้เป็นยอดรวม</p>}
          <div className={styles.historyTotal}>
            <span>รวม {selected.count} รายการ</span><strong>{groupDigits(selected.total)} บาท</strong>
          </div>
        </div>
      )}
    </>
  )
}
