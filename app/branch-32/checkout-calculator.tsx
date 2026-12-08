"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { checkoutCloseoutApi, checkoutGroupLimit, isCheckoutAmounts, type CheckoutCloseout } from "@/lib/branch-32-checkout-types"
import { checkoutChange, checkoutDisplay, checkoutTotal, closeoutAmounts, groupDigits, initialCheckout, reduceCheckout, restoreCheckout, type CheckoutKey } from "./checkout-math"
import CheckoutHistory, { type CheckoutHistoryEntry } from "./checkout-history"
import ConfirmDelete from "./confirm-delete"
import styles from "./checkout-calculator.module.css"

const keys: ReadonlyArray<[CheckoutKey, string, string?]> = [
  ["clear", "C", "ล้างการคำนวณปัจจุบัน"], ["sign", "±", "เปลี่ยนเครื่องหมาย"], ["%", "%", "เปอร์เซ็นต์"], ["/", "÷", "หาร"],
  ["7", "7"], ["8", "8"], ["9", "9"], ["*", "×", "คูณ"],
  ["4", "4"], ["5", "5"], ["6", "6"], ["-", "−", "ลบ"],
  ["1", "1"], ["2", "2"], ["3", "3"], ["+", "+", "บวก"],
  ["backspace", "⌫", "ลบตัวเลขหลักสุดท้าย"], ["0", "0"], [".", ".", "จุดทศนิยม"], ["=", "=", "เท่ากับ"],
]

const cashNotes = ["1000", "500", "100"] as const
type CashPayment = { method: "" | typeof cashNotes[number] | "custom"; custom: string }
const emptyCash: CashPayment = { method: "", custom: "" }
const cashAmountPattern = /^\d{0,16}(?:\.\d{0,2})?$/

function readCash(key: string): CashPayment {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as CashPayment | null
    if (saved && (saved.method === "" || saved.method === "custom" || cashNotes.includes(saved.method)) &&
        typeof saved.custom === "string" && cashAmountPattern.test(saved.custom)) return saved
  } catch {
    // The cash controls can still be used without browser storage.
  }
  return emptyCash
}

type CloseoutLedger = {
  attempt: { id: string; snapshot: string } | null
  history: CheckoutHistoryEntry[]
}

function readLedger(key: string): CloseoutLedger {
  try {
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "null") as CloseoutLedger | null
    if (stored && Array.isArray(stored.history)) {
      let snapshot: unknown
      try { snapshot = JSON.parse(stored.attempt?.snapshot ?? "null") } catch {}
      const amounts = isCheckoutAmounts(snapshot) ? snapshot : undefined
      const history = stored.history.sort((a, b) => b.closedAt.localeCompare(a.closedAt))
      return {
        attempt: stored.attempt,
        history: history.map((row, index) => ({
          ...row,
          customerNumber: row.customerNumber ?? history.length - index,
          amounts: row.amounts ?? (row.id === stored.attempt?.id && amounts?.length === row.count &&
            checkoutTotal(amounts) === row.total ? amounts : undefined),
        })),
      }
    }
  } catch {
    // A missing browser cache starts with an empty history.
  }
  return { attempt: null, history: [] }
}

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
  const calculator = useRef<HTMLElement>(null)
  const enterArmed = useRef(false)
  const list = useRef<HTMLOListElement>(null)
  const expressionLine = useRef<HTMLDivElement>(null)
  const resultLine = useRef<HTMLOutputElement>(null)
  const cashInput = useRef<HTMLInputElement>(null)
  const [state, dispatch] = useReducer(reduceCheckout, storageKey, readSavedCheckout)
  const savedState = useRef(state)
  const ledgerKey = storageKey + ":closeouts"
  const [ledger, setLedger] = useState(() => readLedger(ledgerKey))
  const ledgerRef = useRef(ledger)
  const cashKey = storageKey + ":cash"
  const [cash, setCash] = useState(() => readCash(cashKey))
  const [customCashOpen, setCustomCashOpen] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const savingRef = useRef(false)
  const { result, expression, canAdd, error, groups, total } = useMemo(() => checkoutDisplay(state), [state])
  const amounts = useMemo(() => closeoutAmounts(state), [state])
  const snapshot = useMemo(() => amounts ? JSON.stringify(amounts) : "", [amounts])
  const due = useMemo(() => amounts ? checkoutTotal(amounts) : null, [amounts])
  const received = cash.method === "custom" ? cash.custom : cash.method
  const change = due !== null && /\d/.test(received) ? checkoutChange(due, received) : null
  const alreadyClosed = ledger.attempt?.snapshot === snapshot &&
    ledger.history.some((row) => row.id === ledger.attempt?.id)

  useLayoutEffect(() => {
    if (state === savedState.current) return
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state))
      savedState.current = state
    } catch {
      // The mounted calculator can still be used when browser storage is unavailable.
    }
    if (state.working.phase === "empty" && !state.groups.length && ledgerRef.current.attempt) {
      const next = { ...ledgerRef.current, attempt: null }
      ledgerRef.current = next
      setLedger(next)
      persistLedger(ledgerKey, next)
    }
  }, [state, storageKey, ledgerKey])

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
  }, [groups.length, showHistory])

  useEffect(() => {
    for (const line of [expressionLine.current, resultLine.current]) {
      if (line) line.scrollLeft = line.scrollWidth
    }
  }, [open, showHistory, expression, result, error])

  const onCalculatorKey = useEffectEvent((event: KeyboardEvent) => {
    if (!dialog.current?.open) return
    if (showHistory || event.target === cashInput.current || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
      enterArmed.current = false
      return
    }
    if (event.key === "Enter") {
      if (event.target instanceof Element && event.target.closest("button") && !calculator.current?.contains(event.target)) {
        enterArmed.current = false
        return
      }
      event.preventDefault()
      if (event.repeat) return
      if (enterArmed.current) {
        addGroup()
      } else {
        enterArmed.current = true
        heading.current?.focus({ preventScroll: true })
        dispatch("=")
      }
      return
    }
    enterArmed.current = false
    const key = event.key === "Backspace" ? "backspace" : event.key
    const entry = keys.find(([value]) => value === key)
    if (!entry) return
    event.preventDefault()
    pressKey(entry[0])
  })

  useEffect(() => {
    if (!open) return
    function keydown(event: KeyboardEvent) { onCalculatorKey(event) }
    window.addEventListener("keydown", keydown, true)
    return () => {
      window.removeEventListener("keydown", keydown, true)
      enterArmed.current = false
    }
  }, [open])

  function focusCalculator() {
    enterArmed.current = false
    heading.current?.focus({ preventScroll: true })
  }

  function updateCash(next: CashPayment) {
    setCash(next)
    try {
      window.localStorage.setItem(cashKey, JSON.stringify(next))
    } catch {
      // Keep the active payment amount in memory.
    }
  }

  function clearCheckout() {
    focusCalculator()
    setCustomCashOpen(false)
    updateCash(emptyCash)
    dispatch("clear-all")
  }

  function pressKey(key: CheckoutKey) {
    if (alreadyClosed && /^[0-9.]$/.test(key)) {
      updateLedger({ ...ledgerRef.current, attempt: null })
      clearCheckout()
    } else {
      focusCalculator()
    }
    dispatch(key)
  }

  function addGroup() {
    focusCalculator()
    dispatch("add-group")
  }

  function updateLedger(next: CloseoutLedger) {
    ledgerRef.current = next
    setLedger(next)
    persistLedger(ledgerKey, next)
  }

  async function closeout() {
    if (!amounts || alreadyClosed || savingRef.current) return
    focusCalculator()
    if (amounts.length > checkoutGroupLimit) {
      setSaveError("รายการเกิน 2,000 ชุด กรุณาแบ่งยอด")
      return
    }
    savingRef.current = true
    setSaving(true)
    setSaveError("")
    try {
      const previous = ledgerRef.current.attempt
      const attempt = previous?.snapshot === snapshot ? previous : { id: crypto.randomUUID(), snapshot }
      updateLedger({ ...ledgerRef.current, attempt })
      const response = await fetch(checkoutCloseoutApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: attempt.id, amounts }),
        signal: AbortSignal.timeout(12_000),
      })
      const data = await response.json() as { closeout?: CheckoutCloseout; error?: string }
      if (!response.ok || !data.closeout) throw new Error(data.error || "บันทึกไม่สำเร็จ")
      const latest = ledgerRef.current
      const existing = latest.history.find((row) => row.id === data.closeout?.id)
      const customerNumber = existing?.customerNumber ?? Math.max(0, ...latest.history.map((row) => row.customerNumber)) + 1
      const closed = { ...data.closeout, customerNumber }
      const history = [closed, ...latest.history.filter((row) => row.id !== closed.id)]
        .sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 30)
      updateLedger({ ...latest, history })
    } catch (issue) {
      setSaveError(issue instanceof Error && issue.message === "กรุณาเข้าสู่ระบบอีกครั้ง"
        ? issue.message : "ปิดยอดยังไม่สำเร็จ ยอดยังอยู่ กดปิดยอดเพื่อลองใหม่")
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="checkout-heading"
      onCancel={(event) => event.preventDefault()}>
      <header className={styles.header}>
        <button type="button" className={styles.historyToggle} aria-expanded={showHistory} aria-controls="checkout-history"
          onClick={() => {
            enterArmed.current = false
            if (showHistory) focusCalculator()
            setCustomCashOpen(false)
            setShowHistory((showing) => !showing)
          }}
        >{showHistory ? "กลับไปคิดเงิน" : "ประวัติ"}</button>
        <h2 ref={heading} tabIndex={-1} id="checkout-heading">คิดเงิน</h2>
        <button
          type="button"
          className={styles.close}
          tabIndex={-1}
          onClick={(event) => {
            if (event.detail > 0) {
              setShowHistory(false)
              setCustomCashOpen(false)
              onClose()
            }
          }}
          aria-label="ปิดเครื่องคิดเงิน"
        >×</button>
      </header>
      <section id="checkout-history" className={styles.history} aria-label="ประวัติปิดยอด" hidden={!showHistory}>
        {showHistory && <CheckoutHistory history={ledger.history} />}
      </section>
      {!showHistory && <div className={styles.body}>
        <section className={styles.summary} aria-label="รายการสะสม">
          <div className={styles.summaryHead}>
            <h3>ยอดสะสม</h3>
            <ConfirmDelete className={styles.reset} label="ล้างทั้งหมด" confirmation="ยืนยันล้าง" onConfirm={clearCheckout} />
          </div>
          <div className={styles.summaryMetrics}>
            <p className={styles.total} aria-live="polite"><span>฿</span> {total}</p>
            <div className={styles.cashChange} aria-live="polite" data-short={change?.short} hidden={!change}>
              {change && <><span>{change.short ? "ขาดอีก" : "เงินทอน"}</span><strong>{change.amount}</strong></>}
            </div>
          </div>
          <section className={styles.cash} aria-label="จ่ายด้วยแบงค์">
            <div className={styles.cashHead}>
              <h4>จ่ายด้วยแบงค์</h4>
              <div className={styles.cashAmounts}>
                {canAdd && due !== null && <span>ยอดจ่าย ฿{groupDigits(due)}</span>}
                {cash.method === "custom" && !customCashOpen && /\d/.test(received) && <span>รับ ฿{groupDigits(received)}</span>}
              </div>
            </div>
            <div className={styles.cashNotes}>
              {cashNotes.map((note) => (
                <button type="button" key={note} aria-pressed={cash.method === note} onClick={() => {
                  setCustomCashOpen(false)
                  updateCash({ ...cash, method: note })
                  focusCalculator()
                }}>{groupDigits(note)}</button>
              ))}
              <button type="button" aria-pressed={cash.method === "custom"} aria-controls="checkout-custom-cash"
                aria-expanded={customCashOpen} onClick={() => {
                  flushSync(() => {
                    updateCash({ ...cash, method: "custom" })
                    setCustomCashOpen(true)
                  })
                  cashInput.current?.focus()
                }}>ใส่เอง</button>
            </div>
            <form id="checkout-custom-cash" className={styles.customCash} hidden={!customCashOpen} onSubmit={(event) => {
              event.preventDefault()
              setCustomCashOpen(false)
              focusCalculator()
            }}>
              <input ref={cashInput} type="text" inputMode="decimal" aria-label="เงินที่รับ" placeholder="เงินที่รับ"
                autoComplete="off" value={cash.custom} onChange={(event) => {
                  const value = event.target.value.replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - 0x0e50)).replace(/[,\s]/g, "")
                  if (cashAmountPattern.test(value)) updateCash({ method: "custom", custom: value })
                }} />
              <button type="submit">เสร็จ</button>
            </form>
          </section>
          <ol ref={list} className={styles.groups} aria-label="รายการที่รวมแล้ว">
            {groups.map((amount, index) => (
              <li key={index}>
                <span>ชุดที่ {index + 1}</span>
                <strong>{amount}</strong>
                <button type="button" aria-label={`ลบชุดที่ ${index + 1}`} onClick={() => {
                  focusCalculator()
                  dispatch({ removeGroup: index })
                }}>×</button>
              </li>
            ))}
          </ol>
          {groups.length === 0 && <p className={styles.empty}>ยังไม่มีรายการสะสม</p>}
        </section>
        <section ref={calculator} className={styles.calculator} aria-label="เครื่องคิดเลข">
          <div className={styles.display}>
            <div ref={expressionLine} className={styles.expression}>{expression || "ชุดปัจจุบัน"}</div>
            <output ref={resultLine} className={styles.result} data-error={!!error}>{error || result}</output>
          </div>
          <div className={styles.keys}>
            {keys.map(([key, label, name]) => (
              <button type="button" key={key} aria-label={name} onClick={() => pressKey(key)}>{label}</button>
            ))}
          </div>
          <div className={styles.actions}>
            <button type="button" className={styles.add} disabled={!canAdd} onClick={addGroup}
              title="กด Enter สองครั้งเพื่อรวมยอด">รวม</button>
            <button type="button" className={styles.finish} disabled={!amounts || saving || alreadyClosed} onClick={closeout}>
              {saving ? "กำลังบันทึก…" : alreadyClosed ? "ปิดยอดแล้ว" : "ปิดยอด"}
            </button>
          </div>
          {saveError && <p className={styles.saveError} role="status">{saveError}</p>}
        </section>
      </div>}
    </dialog>
  )
}

function persistLedger(key: string, ledger: CloseoutLedger) {
  try {
    window.localStorage.setItem(key, JSON.stringify(ledger))
  } catch {
    // The active session can still show the saved closeout.
  }
}
