"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { checkoutCloseoutApi, checkoutGroupLimit, isCheckoutAmounts, type CheckoutCloseout } from "@/lib/branch-32-checkout-types"
import { checkoutChange, checkoutDisplay, checkoutTotal, closeoutAmounts, groupDigits, initialCheckout, reduceCheckout, restoreCheckout, type CheckoutKey } from "./checkout-math"
import CheckoutHistory, { type CheckoutHistoryEntry } from "./checkout-history"
import { useCheckoutButtonSound } from "./checkout-sound"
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
const mobileCalculator = "(max-width: 699px)"

function updateGroupFade(element: HTMLDivElement) {
  element.dataset.more = String(element.scrollTop + element.clientHeight < element.scrollHeight - 1)
}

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

type CloseoutAttempt = { id: string; snapshot: string; detached?: boolean }
type CloseoutLedger = {
  attempt: CloseoutAttempt | null
  history: CheckoutHistoryEntry[]
}

function attemptAmounts(attempt: CloseoutAttempt | null) {
  try {
    const amounts: unknown = JSON.parse(attempt?.snapshot ?? "null")
    return isCheckoutAmounts(amounts) ? amounts : null
  } catch {
    return null
  }
}

function mergeHistory(preferred: CheckoutHistoryEntry[], other: CheckoutHistoryEntry[]) {
  const byId = new Map([...other, ...preferred].map((row) => [row.id, row]))
  return [...byId.values()].sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 30)
}

function readLedger(key: string): CloseoutLedger {
  try {
    const stored = JSON.parse(window.localStorage.getItem(key) ?? "null") as CloseoutLedger | null
    if (stored && Array.isArray(stored.history)) {
      const amounts = attemptAmounts(stored.attempt)
      const history = stored.history.filter((row) => row && typeof row.id === "string" &&
        typeof row.closedAt === "string" && Number.isFinite(Date.parse(row.closedAt)) &&
        Number.isSafeInteger(row.count) && typeof row.total === "string" && /^-?\d+\.\d{2}$/.test(row.total))
        .sort((a, b) => b.closedAt.localeCompare(a.closedAt))
      return {
        attempt: amounts && typeof stored.attempt?.id === "string" ? stored.attempt : null,
        history: history.map((row, index) => ({
          ...row,
          customerNumber: Number.isSafeInteger(row.customerNumber) && row.customerNumber > 0
            ? row.customerNumber : history.length - index,
          amounts: isCheckoutAmounts(row.amounts) ? row.amounts : (row.id === stored.attempt?.id && amounts?.length === row.count &&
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

function persistEmptyDraft(storageKey: string, cashKey: string) {
  try {
    window.localStorage.setItem(cashKey, JSON.stringify(emptyCash))
    window.localStorage.setItem(storageKey, JSON.stringify(initialCheckout))
    return true
  } catch {
    return false
  }
}

export default function CheckoutCalculator({ open, onClose, storageKey }: {
  open: boolean
  onClose: () => void
  storageKey: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const switchingFullscreen = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const calculator = useRef<HTMLElement>(null)
  const enterArmed = useRef(false)
  const list = useRef<HTMLDivElement>(null)
  const activeList = useRef<HTMLOListElement>(null)
  const expressionLine = useRef<HTMLDivElement>(null)
  const resultLine = useRef<HTMLOutputElement>(null)
  const cashInput = useRef<HTMLInputElement>(null)
  const ledgerKey = storageKey + ":closeouts"
  const cashKey = storageKey + ":cash"
  const [startup] = useState(() => {
    const ledger = readLedger(ledgerKey)
    const draft = readSavedCheckout(storageKey)
    const { attempt } = ledger
    const acknowledged = !!attempt && ledger.history.some((row) => row.id === attempt.id)
    const settled = acknowledged && !attempt.detached && attempt.snapshot === JSON.stringify(closeoutAmounts(draft))
    return {
      ledger, acknowledged, settled, draft: settled ? initialCheckout : draft,
      cash: settled ? emptyCash : readCash(cashKey),
    }
  })
  const [state, dispatch] = useReducer(reduceCheckout, startup.draft)
  const savedState = useRef(state)
  const [ledger, setLedger] = useState(startup.ledger)
  const ledgerRef = useRef(ledger)
  const [cash, setCash] = useState(startup.cash)
  const [customCashOpen, setCustomCashOpen] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [billToOpen, setBillToOpen] = useState("")
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" && window.matchMedia(mobileCalculator).matches)
  const [fullscreen, setFullscreen] = useState<"viewport" | "native" | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const savingRef = useRef(false)
  const playButtonSound = useCheckoutButtonSound()
  const { result, expression, canAdd, error, groups, total } = useMemo(() => checkoutDisplay(state), [state])
  const displayedGroups = mobile ? [...groups].reverse() : groups
  const amounts = useMemo(() => closeoutAmounts(state), [state])
  const snapshot = useMemo(() => amounts ? JSON.stringify(amounts) : "", [amounts])
  const currentSnapshot = useRef(snapshot)
  const due = useMemo(() => amounts ? checkoutTotal(amounts) : null, [amounts])
  const received = cash.method === "custom" ? cash.custom : cash.method
  const change = due !== null && /\d/.test(received) ? checkoutChange(due, received) : null
  const attempt = ledger.attempt
  const pending = attempt && !ledger.history.some((row) => row.id === attempt.id) ? attempt : null
  const lockedDraft = !!attempt && !attempt.detached && attempt.snapshot === snapshot
  const alreadyClosed = lockedDraft && !pending
  const latestBillId = ledger.history[0]?.id

  useLayoutEffect(() => {
    currentSnapshot.current = snapshot
  }, [snapshot])

  useLayoutEffect(() => {
    if (!startup.acknowledged) return
    const saved = !startup.settled || persistEmptyDraft(storageKey, cashKey)
    const ledger = { ...ledgerRef.current, attempt: null }
    ledgerRef.current = ledger
    setLedger(ledger)
    if (saved) persistLedger(ledgerKey, ledger)
  }, [startup, storageKey, cashKey, ledgerKey])

  useLayoutEffect(() => {
    if (state === savedState.current) return
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state))
      savedState.current = state
    } catch {
      // The mounted calculator can still be used when browser storage is unavailable.
    }
  }, [state, storageKey])

  useLayoutEffect(() => {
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
    const media = window.matchMedia(mobileCalculator)
    function resize() {
      setMobile(media.matches)
      if (media.matches) {
        setFullscreen(null)
        if (document.fullscreenElement === surface.current) void document.exitFullscreen().catch(() => {})
      }
    }
    media.addEventListener("change", resize)
    return () => media.removeEventListener("change", resize)
  }, [])

  useEffect(() => {
    function syncFullscreen() {
      if (document.fullscreenElement === surface.current) {
        if (!dialog.current?.open || window.matchMedia(mobileCalculator).matches) {
          void document.exitFullscreen().catch(() => {})
        } else {
          setFullscreen("native")
        }
      } else {
        setFullscreen((mode) => mode === "native" ? null : mode)
      }
    }
    document.addEventListener("fullscreenchange", syncFullscreen)
    return () => document.removeEventListener("fullscreenchange", syncFullscreen)
  }, [])

  useLayoutEffect(() => {
    const element = list.current
    if (!element || !open) return
    element.scrollTop = mobile ? 0 : Math.max(0, (activeList.current?.offsetHeight ?? 0) - element.clientHeight)
    updateGroupFade(element)
  }, [groups.length, latestBillId, mobile, open, showHistory])

  useEffect(() => {
    for (const line of [expressionLine.current, resultLine.current]) {
      if (line) line.scrollLeft = line.scrollWidth
    }
  }, [open, showHistory, expression, result, error])

  const onCalculatorKey = useEffectEvent((event: KeyboardEvent) => {
    if (!dialog.current?.open) return
    if (event.key === "Escape" && fullscreen === "viewport") {
      event.preventDefault()
      setFullscreen(null)
      focusCalculator()
      return
    }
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
      playButtonSound()
      if (enterArmed.current) {
        addGroup()
      } else {
        enterArmed.current = true
        heading.current?.focus({ preventScroll: true })
        if (!lockedDraft) dispatch("=")
      }
      return
    }
    enterArmed.current = false
    const key = event.key === "Backspace" ? "backspace" : event.key
    const entry = keys.find(([value]) => value === key)
    if (!entry) return
    event.preventDefault()
    playButtonSound()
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

  async function toggleFullscreen() {
    const element = surface.current
    if (!element || switchingFullscreen.current) return
    focusCalculator()
    if (fullscreen === "viewport") {
      setFullscreen(null)
      return
    }
    switchingFullscreen.current = true
    try {
      if (document.fullscreenElement === element) {
        await document.exitFullscreen().catch(() => {})
        return
      }
      if (document.fullscreenEnabled && typeof element.requestFullscreen === "function") {
        try {
          await element.requestFullscreen()
          return
        } catch {
          // Embedded or restricted browsers can still fill the viewport.
        }
      }
      if (dialog.current?.open && !window.matchMedia(mobileCalculator).matches) setFullscreen("viewport")
    } finally {
      switchingFullscreen.current = false
    }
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
    if (attempt && !attempt.detached) {
      updateLedger({ ...ledgerRef.current, attempt: pending ? { ...pending, detached: true } : null })
    }
    resetDraft()
  }

  function resetDraft() {
    setCustomCashOpen(false)
    setCash(emptyCash)
    dispatch("clear-all")
    const saved = persistEmptyDraft(storageKey, cashKey)
    if (saved) savedState.current = initialCheckout
    return saved
  }

  function pressKey(key: CheckoutKey) {
    if (lockedDraft) {
      if (!/^[0-9.-]$/.test(key) && key !== "sign" && key !== "clear") return
      clearCheckout()
    } else {
      focusCalculator()
    }
    dispatch(key)
  }

  function addGroup() {
    focusCalculator()
    if (!lockedDraft) dispatch("add-group")
  }

  function updateLedger(next: CloseoutLedger, persist = true) {
    const updated = { ...next, history: mergeHistory(next.history, readLedger(ledgerKey).history) }
    ledgerRef.current = updated
    setLedger(updated)
    if (persist) persistLedger(ledgerKey, updated)
  }

  async function closeout() {
    const submitted = pending ? attemptAmounts(pending) : amounts
    if (!submitted || alreadyClosed || savingRef.current) return
    focusCalculator()
    if (submitted.length > checkoutGroupLimit) {
      setSaveError("รายการเกิน 2,000 ชุด กรุณาแบ่งยอด")
      return
    }
    savingRef.current = true
    setSaving(true)
    setSaveError("")
    try {
      const attempt = pending ?? { id: crypto.randomUUID(), snapshot }
      updateLedger({ ...ledgerRef.current, attempt })
      const response = await fetch(checkoutCloseoutApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: attempt.id, amounts: submitted }),
        signal: AbortSignal.timeout(12_000),
      })
      const data = await response.json() as { closeout?: CheckoutCloseout; error?: string }
      if (!response.ok || !data.closeout) throw new Error(data.error || "บันทึกไม่สำเร็จ")
      const latest = ledgerRef.current
      const known = mergeHistory(readLedger(ledgerKey).history, latest.history)
      const existing = known.find((row) => row.id === data.closeout?.id)
      const customerNumber = existing?.customerNumber ?? Math.max(0, ...known.map((row) => row.customerNumber)) + 1
      const closed = { ...data.closeout, customerNumber }
      const history = mergeHistory([closed], known)
      const finished = latest.attempt?.id === closed.id
      const resetCurrent = finished && !latest.attempt?.detached && currentSnapshot.current === attempt.snapshot
      if (resetCurrent) {
        // Persist the acknowledgement before clearing the saved draft.
        updateLedger({ attempt, history })
        const saved = resetDraft()
        updateLedger({ attempt: null, history }, saved)
      } else {
        updateLedger({ attempt: finished ? null : latest.attempt, history })
      }
    } catch (issue) {
      setSaveError(issue instanceof Error && issue.message === "กรุณาเข้าสู่ระบบอีกครั้ง"
        ? issue.message : "ปิดยอดยังไม่สำเร็จ ยอดยังอยู่ กดปิดยอดเพื่อลองใหม่")
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="checkout-heading" data-expanded={fullscreen}
      onCancel={(event) => event.preventDefault()} onClickCapture={(event) => {
        const button = event.target instanceof Element ? event.target.closest("button") : null
        if (event.isTrusted && button && !button.disabled &&
            (event.detail > 0 || !button.hasAttribute("data-pointer-only"))) playButtonSound()
      }}>
      <div ref={surface} className={styles.surface}>
        <header className={styles.header}>
          <button type="button" className={styles.historyToggle} aria-expanded={showHistory} aria-controls="checkout-history"
            onClick={() => {
              enterArmed.current = false
              if (showHistory) focusCalculator()
              setCustomCashOpen(false)
              setBillToOpen("")
              setShowHistory((showing) => !showing)
            }}
          >{showHistory ? "กลับไปคิดเงิน" : "ประวัติ"}</button>
          <h2 ref={heading} tabIndex={-1} id="checkout-heading">คิดเงิน</h2>
          <div className={styles.windowControls}>
            <button type="button" className={styles.fullscreenToggle} aria-pressed={!!fullscreen}
              aria-label={fullscreen ? "คืนขนาดเครื่องคิดเงิน" : "ขยายเครื่องคิดเงินเต็มจอ"}
              title={fullscreen ? "คืนขนาด" : "ขยายเต็มจอ"} onClick={toggleFullscreen}>
              <span className={styles.fullscreenIcon} aria-hidden="true" />
            </button>
            <button
              type="button"
              className={styles.close}
              tabIndex={-1}
              data-pointer-only=""
              onClick={(event) => {
                if (event.detail > 0) {
                  setFullscreen(null)
                  if (document.fullscreenElement === surface.current) void document.exitFullscreen().catch(() => {})
                  setShowHistory(false)
                  setCustomCashOpen(false)
                  onClose()
                }
              }}
              aria-label="ปิดเครื่องคิดเงิน"
            >×</button>
          </div>
        </header>
        <section id="checkout-history" className={styles.history} aria-label="ประวัติปิดยอด" hidden={!showHistory}>
          {showHistory && <CheckoutHistory history={ledger.history} initialBillId={billToOpen} />}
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
            <div className={styles.groupViewport}>
              <div ref={list} className={styles.groups} data-empty={!groups.length && !ledger.history.length}
                onScroll={(event) => updateGroupFade(event.currentTarget)}>
                <ol ref={activeList} className={styles.activeGroups} aria-label="รายการที่รวมแล้ว">
                  {displayedGroups.map((amount, position) => {
                    const index = mobile ? groups.length - position - 1 : position
                    return (
                      <li key={index}>
                        <span>รายการที่ {index + 1}</span>
                        <strong>{amount}</strong>
                        <button type="button" aria-label={`ลบรายการที่ ${index + 1}`} disabled={lockedDraft} onClick={() => {
                          focusCalculator()
                          dispatch({ removeGroup: index })
                        }}>×</button>
                      </li>
                    )
                  })}
                </ol>
                {!!ledger.history.length && <ol aria-label="ยอดบิลที่ปิดแล้ว">
                  {ledger.history.map((bill) => (
                    <li key={bill.id}>
                      <button type="button" className={styles.closedBill} onClick={() => {
                        enterArmed.current = false
                        setCustomCashOpen(false)
                        setBillToOpen(bill.id)
                        setShowHistory(true)
                      }}>
                        <span>ยอดบิล {bill.customerNumber}</span>
                        <strong>฿{groupDigits(bill.total)}</strong>
                        <span className={styles.historyChevron} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ol>}
              </div>
              {groups.length === 0 && ledger.history.length === 0 && <p className={styles.empty}>ยังไม่มีรายการสะสม</p>}
            </div>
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
              <button type="button" className={styles.finish} disabled={(!amounts && !pending) || saving || alreadyClosed} onClick={closeout}>
                {saving ? "กำลังบันทึก…" : alreadyClosed ? "ปิดยอดแล้ว" : pending && !lockedDraft ? "ลองปิดยอดเดิม" : "ปิดยอด"}
              </button>
              <button type="button" className={styles.add} disabled={!canAdd || lockedDraft} onClick={addGroup}
                title="กด Enter สองครั้งเพื่อรวมยอด">รวม</button>
            </div>
            {saveError && <p className={styles.saveError} role="status">{saveError}</p>}
          </section>
        </div>}
      </div>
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
