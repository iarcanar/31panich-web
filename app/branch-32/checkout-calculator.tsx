"use client"

import { useEffect, useLayoutEffect, useReducer, useRef, type KeyboardEvent } from "react"
import { checkoutDisplay, initialCheckout, reduceCheckout, restoreCheckout, type CheckoutKey } from "./checkout-math"
import ConfirmDelete from "./confirm-delete"
import styles from "./checkout-calculator.module.css"

const keys: ReadonlyArray<[CheckoutKey, string, string?]> = [
  ["clear", "C", "ล้างการคำนวณปัจจุบัน"], ["sign", "±", "เปลี่ยนเครื่องหมาย"], ["%", "%", "เปอร์เซ็นต์"], ["/", "÷", "หาร"],
  ["7", "7"], ["8", "8"], ["9", "9"], ["*", "×", "คูณ"],
  ["4", "4"], ["5", "5"], ["6", "6"], ["-", "−", "ลบ"],
  ["1", "1"], ["2", "2"], ["3", "3"], ["+", "+", "บวก"],
  ["backspace", "⌫", "ลบตัวเลขหลักสุดท้าย"], ["0", "0"], [".", ".", "จุดทศนิยม"], ["=", "=", "เท่ากับ"],
]

function readSavedCheckout(key: string) {
  try {
    return restoreCheckout(window.localStorage.getItem(key))
  } catch {
    return initialCheckout
  }
}

export default function CheckoutCalculator({ open, onClose, storageKey }: {
  open: boolean
  onClose: () => void
  storageKey: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const expressionLine = useRef<HTMLDivElement>(null)
  const resultLine = useRef<HTMLOutputElement>(null)
  const [state, dispatch] = useReducer(reduceCheckout, storageKey, readSavedCheckout)
  const savedState = useRef(state)
  const { result, expression, canAdd, error, groups, total } = checkoutDisplay(state)

  useLayoutEffect(() => {
    if (state === savedState.current) return
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state))
      savedState.current = state
    } catch {
      // The mounted calculator can still be used when browser storage is unavailable.
    }
  }, [state, storageKey])

  useEffect(() => {
    const element = dialog.current
    if (open && element && !element.open) {
      element.setAttribute("closedby", "none")
      element.showModal()
      heading.current?.focus({ preventScroll: true })
    } else if (!open && element?.open) {
      element.close()
    }
  }, [open])

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [groups.length])

  useEffect(() => {
    for (const line of [expressionLine.current, resultLine.current]) {
      if (line) line.scrollLeft = line.scrollWidth
    }
  }, [open, expression, result, error])

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    if (event.key === "Enter" && event.target instanceof Element && event.target.closest("button")) return
    const key = event.key === "Enter" ? "=" : event.key === "Backspace" ? "backspace" : event.key
    const entry = keys.find(([value]) => value === key)
    if (!entry) return
    event.preventDefault()
    heading.current?.focus({ preventScroll: true })
    dispatch(entry[0])
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="checkout-heading" onKeyDown={onKeyDown}
      onCancel={(event) => event.preventDefault()}>
      <header className={styles.header}>
        <h2 ref={heading} tabIndex={-1} id="checkout-heading">คิดเงิน</h2>
        <button
          type="button"
          className={styles.close}
          tabIndex={-1}
          onClick={(event) => { if (event.detail > 0) onClose() }}
          aria-label="ปิดเครื่องคิดเงิน"
        >×</button>
      </header>
      <div className={styles.body}>
        <section className={styles.summary} aria-label="รายการสะสม">
          <div className={styles.summaryHead}>
            <h3>ยอดสะสม</h3>
            <ConfirmDelete className={styles.reset} label="ล้างทั้งหมด" confirmation="ยืนยันล้าง" onConfirm={() => dispatch("clear-all")} />
          </div>
          <p className={styles.total} aria-live="polite"><span>฿</span> {total}</p>
          <ol ref={list} className={styles.groups} aria-label="รายการที่รวมแล้ว">
            {groups.map((amount, index) => (
              <li key={index}>
                <span>ชุดที่ {index + 1}</span>
                <strong>{amount}</strong>
                <button type="button" aria-label={`ลบชุดที่ ${index + 1}`} onClick={() => dispatch({ removeGroup: index })}>×</button>
              </li>
            ))}
          </ol>
          {groups.length === 0 && <p className={styles.empty}>ยังไม่มีรายการสะสม</p>}
        </section>
        <section className={styles.calculator} aria-label="เครื่องคิดเลข">
          <div className={styles.display}>
            <div ref={expressionLine} className={styles.expression}>{expression || "ชุดปัจจุบัน"}</div>
            <output ref={resultLine} className={styles.result} data-error={!!error}>{error || result}</output>
          </div>
          <div className={styles.keys}>
            {keys.map(([key, label, name]) => (
              <button type="button" key={key} aria-label={name} onClick={() => dispatch(key)}>{label}</button>
            ))}
          </div>
          <button type="button" className={styles.add} disabled={!canAdd} onClick={() => dispatch("add-group")}>รวม</button>
        </section>
      </div>
    </dialog>
  )
}
