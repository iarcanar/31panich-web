"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { checkoutCloseoutApi, checkoutGroupLimit, isCheckoutAmounts, type CheckoutCloseout } from "@/lib/branch-32-checkout-types"
import { mirrorFormulaLimit, mirrorRowLimit, type MirrorView } from "@/lib/branch-32-mirror-types"
import { checkoutChange, checkoutDisplay, checkoutTotal, closeoutAmounts, closeoutFormulas, groupDigits, initialCheckout, reduceCheckout, restoreCheckout, type CheckoutKey } from "./checkout-math"
import CheckoutHistory, { type CheckoutHistoryEntry } from "./checkout-history"
import CheckoutMirrorHost from "./checkout-mirror-host"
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
type CashPayment = { method: "" | typeof cashNotes[number] | "custom" | "transfer"; custom: string }
const emptyCash: CashPayment = { method: "", custom: "" }
const cashAmountPattern = /^\d{0,16}(?:\.\d{0,2})?$/
const mobileCalculator = "(max-width: 699px)"

function updateGroupFade(element: HTMLOListElement) {
  element.dataset.more = String(element.scrollTop + element.clientHeight < element.scrollHeight - 1)
}

function readCash(key: string): CashPayment {
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? "null") as CashPayment | null
    if (saved && (saved.method === "" || saved.method === "custom" || saved.method === "transfer" || cashNotes.includes(saved.method)) &&
        typeof saved.custom === "string" && cashAmountPattern.test(saved.custom)) return saved
  } catch {
    // The cash controls can still be used without browser storage.
  }
  return emptyCash
}

type CloseoutAttempt = {
  id: string
  snapshot: string
  detached?: boolean
  /** Formulas of the submitted amounts, kept for the history entry. */
  formulas?: string[]
  /** Id of the closed bill being edited: it leaves the history and its number carries over once this closes. */
  replaces?: string
}
type CloseoutLedger = {
  attempt: CloseoutAttempt | null
  history: CheckoutHistoryEntry[]
  deletedIds: string[]
  lastBillNumber: number
}

function attemptAmounts(attempt: CloseoutAttempt | null) {
  try {
    const amounts: unknown = JSON.parse(attempt?.snapshot ?? "null")
    return isCheckoutAmounts(amounts) ? amounts : null
  } catch {
    return null
  }
}

// Keep the end of a long formula, starting at a whole number so "1,234" never shows as "…234".
function clipFormula(formula: string) {
  if (formula.length <= mirrorFormulaLimit) return formula
  const tail = formula.slice(2 - mirrorFormulaLimit)
  return "… " + tail.slice(tail.indexOf(" ") + 1)
}

function isFormulas(value: unknown, count: number): value is string[] {
  return Array.isArray(value) && value.length === count && value.every((formula) => typeof formula === "string")
}

function mergeHistory(preferred: CheckoutHistoryEntry[], other: CheckoutHistoryEntry[], deletedIds: string[]) {
  const byId = new Map([...other, ...preferred].map((row) => [row.id, row]))
  for (const id of deletedIds) byId.delete(id)
  return [...byId.values()].sort((a, b) => b.closedAt.localeCompare(a.closedAt)).slice(0, 30)
}

function mergeLedger(next: CloseoutLedger, cached: CloseoutLedger): CloseoutLedger {
  const deletedIds = [...new Set([...next.deletedIds, ...cached.deletedIds])]
  return {
    ...next, deletedIds,
    history: mergeHistory(next.history, cached.history, deletedIds),
    lastBillNumber: Math.max(next.lastBillNumber, cached.lastBillNumber),
  }
}

function wasClosed(ledger: CloseoutLedger, id: string) {
  return ledger.deletedIds.includes(id) || ledger.history.some((row) => row.id === id)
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
      const deletedIds = Array.isArray(stored.deletedIds) ? stored.deletedIds.filter((id) => typeof id === "string") : []
      const entries = history.map((row, index) => {
        const rowAmounts = isCheckoutAmounts(row.amounts) ? row.amounts : (row.id === stored.attempt?.id && amounts?.length === row.count &&
          checkoutTotal(amounts) === row.total ? amounts : undefined)
        return {
          ...row,
          customerNumber: Number.isSafeInteger(row.customerNumber) && row.customerNumber > 0
            ? row.customerNumber : history.length - index,
          amounts: rowAmounts,
          formulas: rowAmounts && isFormulas(row.formulas, rowAmounts.length) ? row.formulas : undefined,
        }
      })
      return {
        attempt: amounts && typeof stored.attempt?.id === "string" ? stored.attempt : null,
        history: mergeHistory(entries, [], deletedIds),
        deletedIds,
        lastBillNumber: Math.max(0, Number.isSafeInteger(stored.lastBillNumber) ? stored.lastBillNumber : 0,
          ...entries.map((row) => row.customerNumber)),
      }
    }
  } catch {
    // A missing browser cache starts with an empty history.
  }
  return { attempt: null, history: [], deletedIds: [], lastBillNumber: 0 }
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
  const list = useRef<HTMLOListElement>(null)
  const expressionLine = useRef<HTMLDivElement>(null)
  const resultLine = useRef<HTMLOutputElement>(null)
  const cashInput = useRef<HTMLInputElement>(null)
  const ledgerKey = storageKey + ":closeouts"
  const cashKey = storageKey + ":cash"
  const [startup] = useState(() => {
    const ledger = readLedger(ledgerKey)
    const draft = readSavedCheckout(storageKey)
    const { attempt } = ledger
    const acknowledged = !!attempt && wasClosed(ledger, attempt.id)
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
  const [mobile, setMobile] = useState(() => typeof window !== "undefined" && window.matchMedia(mobileCalculator).matches)
  const [fullscreen, setFullscreen] = useState<"viewport" | "native" | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState("")
  const [closedDisplay, setClosedDisplay] = useState<Extract<MirrorView, { view: "checkout" }> | null>(null)
  const savingRef = useRef(false)
  const playButtonSound = useCheckoutButtonSound()
  const { result, expression, canAdd, error, groups, formulas, total } = useMemo(() => checkoutDisplay(state), [state])
  const displayedGroups = mobile ? [...groups].reverse() : groups
  const amounts = useMemo(() => closeoutAmounts(state), [state])
  const snapshot = useMemo(() => amounts ? JSON.stringify(amounts) : "", [amounts])
  const currentSnapshot = useRef(snapshot)
  const due = useMemo(() => amounts ? checkoutTotal(amounts) : null, [amounts])
  const transferAmount = due !== null && Number(due) > 0 ? due : ""
  const isTransfer = cash.method === "transfer"
  const received = isTransfer ? transferAmount : cash.method === "custom" ? cash.custom : cash.method
  const currentReceived = useRef(received)
  const change = due !== null && /\d/.test(received) ? checkoutChange(due, received) : null
  const mirrorView = useMemo<MirrorView>(() => !open || showHistory ? { view: "paused" } : closedDisplay ?? {
    view: "checkout",
    expression: expression.slice(-2_000),
    current: error || result,
    subtotal: total,
    amountDue: due !== null ? groupDigits(due) : null,
    paymentReady: false,
    closed: false,
    received: /\d/.test(received) ? groupDigits(received) : null,
    change: change && !change.short ? change.amount : null,
    shortfall: change?.short ? change.amount : null,
    rows: groups.slice(-mirrorRowLimit),
    rowFormulas: formulas.slice(-mirrorRowLimit).map(clipFormula),
    rowCount: groups.length,
    saving,
    error: !!error,
  }, [open, showHistory, closedDisplay, expression, result, error, total, due, received, change?.amount, change?.short, groups, formulas, saving])
  const attempt = ledger.attempt
  const pending = attempt && !wasClosed(ledger, attempt.id) ? attempt : null
  const lockedDraft = !!attempt && !attempt.detached && attempt.snapshot === snapshot
  const alreadyClosed = lockedDraft && !pending
  const hasReceived = Number(received) > 0
  const needsReceived = !!amounts && !pending && !alreadyClosed && !hasReceived
  const canCloseout = !alreadyClosed && (!!pending || (!!amounts && hasReceived))
  const cashHeading = needsReceived ? (isTransfer ? "ยอดโอนต้องมากกว่าศูนย์" : "ระบุเงินรับก่อนปิดยอด") : "รับเงิน"

  useLayoutEffect(() => {
    currentSnapshot.current = snapshot
    currentReceived.current = received
  }, [snapshot, received])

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
    element.scrollTop = mobile ? 0 : element.scrollHeight
    updateGroupFade(element)
  }, [groups.length, mobile, open, showHistory])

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
    setClosedDisplay(null)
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
    setClosedDisplay(null)
    dispatch(key)
  }

  function addGroup() {
    focusCalculator()
    if (!lockedDraft) dispatch("add-group")
  }

  function updateLedger(next: CloseoutLedger, persist = true) {
    const updated = mergeLedger(next, readLedger(ledgerKey))
    ledgerRef.current = updated
    setLedger(updated)
    if (persist) persistLedger(ledgerKey, updated)
  }

  // Reopen a closed bill whose customer has not paid yet; closing it again replaces that bill.
  function editBill(id: string) {
    // Read what other tabs saved too: a bill another tab already replaced is gone from this list.
    const latest = mergeLedger(ledgerRef.current, readLedger(ledgerKey))
    const bill = latest.history.find((row) => row.id === id)
    if (!bill?.amounts || pending || savingRef.current) {
      if (!bill) updateLedger(latest)
      return
    }
    if (attempt && !attempt.detached) updateLedger({ ...latest, attempt: null })
    setClosedDisplay(null)
    setCustomCashOpen(false)
    updateCash(emptyCash)
    dispatch({ loadBill: {
      id: bill.id, number: bill.customerNumber, total: bill.total, amounts: bill.amounts, formulas: bill.formulas,
    } })
    setShowHistory(false)
    focusCalculator()
  }

  function removeHistory(id?: string) {
    const latest = mergeLedger(ledgerRef.current, readLedger(ledgerKey))
    const removed = id ? [id] : latest.history.map((row) => row.id)
    updateLedger({ ...latest, deletedIds: [...latest.deletedIds, ...removed] })
  }

  async function closeout() {
    const submitted = pending ? attemptAmounts(pending) : amounts
    if (!canCloseout || !submitted || savingRef.current) return
    focusCalculator()
    if (submitted.length > checkoutGroupLimit) {
      setSaveError("รายการเกิน 2,000 ชุด กรุณาแบ่งยอด")
      return
    }
    savingRef.current = true
    setSaving(true)
    setSaveError("")
    try {
      const editing = state.editingBill
      const attempt: CloseoutAttempt = pending ?? {
        id: crypto.randomUUID(), snapshot, formulas: closeoutFormulas(state)?.slice(),
        ...(editing ? { replaces: editing.id } : {}),
      }
      // A retried attempt comes from browser storage, so check its shape before trusting it.
      const replaces = typeof attempt.replaces === "string" ? attempt.replaces : undefined
      updateLedger({ ...ledgerRef.current, attempt })
      const response = await fetch(checkoutCloseoutApi, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: attempt.id, amounts: submitted, replaces }),
        signal: AbortSignal.timeout(12_000),
      })
      const data = await response.json() as { closeout?: CheckoutCloseout; error?: string }
      if (!response.ok || !data.closeout) throw new Error(data.error || "บันทึกไม่สำเร็จ")
      const latest = mergeLedger(ledgerRef.current, readLedger(ledgerKey))
      const existing = latest.history.find((row) => row.id === data.closeout?.id)
      // An edited bill takes over the number of the bill it replaces, which leaves the history.
      // Only while that bill is still listed: if another tab already replaced or removed it,
      // reusing its number would give two bills the same number.
      const replaced = replaces ? latest.history.find((row) => row.id === replaces) : undefined
      const deletedIds = replaces ? [...latest.deletedIds, replaces] : latest.deletedIds
      const customerNumber = existing?.customerNumber ?? replaced?.customerNumber ??
        (latest.deletedIds.includes(data.closeout.id) ? latest.lastBillNumber : latest.lastBillNumber + 1)
      const formulas = isFormulas(attempt.formulas, submitted.length) ? attempt.formulas : undefined
      const closed = { ...data.closeout, customerNumber, formulas }
      const history = mergeHistory([closed], latest.history, deletedIds)
      const updated = { ...latest, deletedIds, history, lastBillNumber: Math.max(latest.lastBillNumber, customerNumber) }
      const finished = latest.attempt?.id === closed.id
      const resetCurrent = finished && !latest.attempt?.detached && currentSnapshot.current === attempt.snapshot
      if (resetCurrent) {
        // Persist the acknowledgement before clearing the saved draft.
        updateLedger({ ...updated, attempt })
        const finalTotal = groupDigits(closed.total)
        const cashReceived = currentReceived.current
        const cashEntered = /\d/.test(cashReceived)
        const finalChange = cashEntered ? checkoutChange(closed.total, cashReceived) : null
        const saved = resetDraft()
        // The customer display keeps the closed bill's items under the total while the customer pays.
        setClosedDisplay({
          view: "checkout", closed: true, paymentReady: Number(closed.total) > 0,
          expression: "", current: "0", subtotal: finalTotal, amountDue: finalTotal,
          received: cashEntered ? groupDigits(cashReceived) : null,
          change: finalChange && !finalChange.short ? finalChange.amount : null,
          shortfall: finalChange?.short ? finalChange.amount : null,
          rows: submitted.slice(-mirrorRowLimit).map(groupDigits),
          rowFormulas: (formulas ?? submitted.map(() => "")).slice(-mirrorRowLimit).map(clipFormula),
          rowCount: submitted.length, saving: false, error: false,
        })
        updateLedger({ ...updated, attempt: null }, saved)
      } else {
        updateLedger({ ...updated, attempt: finished ? null : latest.attempt })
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
          <div className={styles.headerActions}>
            <button type="button" className={styles.historyToggle} aria-expanded={showHistory} aria-controls="checkout-history"
              onClick={() => {
                enterArmed.current = false
                if (showHistory) focusCalculator()
                setCustomCashOpen(false)
                setShowHistory((showing) => !showing)
              }}
            >{showHistory ? "กลับไปคิดเงิน" : "ประวัติ"}</button>
            <CheckoutMirrorHost open={open} view={mirrorView} storageKey={storageKey + ":mirror"} />
          </div>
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
          {showHistory && <CheckoutHistory history={ledger.history} onRemove={removeHistory} onEdit={editBill}
            editLocked={!!pending || saving} draftInUse={state.groups.length > 0 || state.working.phase !== "empty"} />}
        </section>
        {!showHistory && <div className={styles.body}>
          <section className={styles.summary} aria-label="รายการสะสม">
            <div className={styles.summaryHead}>
              <h3 data-editing={!!state.editingBill}>
                {state.editingBill
                  ? `แก้บิล ${state.editingBill.number} · ยอดเดิม ฿${groupDigits(state.editingBill.total)}`
                  : "ยอดสะสม"}
              </h3>
              <ConfirmDelete className={styles.reset} label="ล้างทั้งหมด" confirmation="ยืนยันล้าง" onConfirm={clearCheckout} />
            </div>
            <div className={styles.summaryMetrics}>
              <p className={styles.total} aria-live="polite"><span>฿</span> {total}</p>
              <div className={styles.cashChange} aria-live="polite" data-short={change?.short} hidden={!change}>
                {change && <><span>{change.short ? "ขาดอีก" : "เงินทอน"}</span><strong>{change.amount}</strong></>}
              </div>
            </div>
            <section className={styles.cash} aria-label="รับชำระเงิน">
              <div className={styles.cashHead}>
                <h4 id="checkout-cash-heading">{cashHeading}</h4>
                <div className={styles.cashAmounts}>
                  {isTransfer && transferAmount && <span>ยอดโอน ฿{groupDigits(transferAmount)}</span>}
                  {!isTransfer && canAdd && due !== null && <span>ยอดจ่าย ฿{groupDigits(due)}</span>}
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
                <button type="button" aria-pressed={isTransfer} disabled={!transferAmount} onClick={() => {
                  setCustomCashOpen(false)
                  updateCash({ ...cash, method: "transfer" })
                  focusCalculator()
                }}>โอนเงิน</button>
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
              <ol ref={list} className={styles.groups} data-empty={!groups.length} aria-label="รายการที่รวมแล้ว"
                onScroll={(event) => updateGroupFade(event.currentTarget)}>
                {displayedGroups.map((amount, position) => {
                  const index = mobile ? groups.length - position - 1 : position
                  return (
                    <li key={index}>
                      <span>รายการที่ {index + 1}</span>
                      {formulas[index] && <span className={styles.groupFormula}>{formulas[index]} =</span>}
                      <strong>{amount}</strong>
                      <button type="button" aria-label={`ลบรายการที่ ${index + 1}`} disabled={lockedDraft} onClick={() => {
                        focusCalculator()
                        dispatch({ removeGroup: index })
                      }}>×</button>
                    </li>
                  )
                })}
              </ol>
              {groups.length === 0 && <p className={styles.empty}>ยังไม่มีรายการสะสม</p>}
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
              <button type="button" className={styles.finish} disabled={!canCloseout || saving}
                aria-describedby={needsReceived ? "checkout-cash-heading" : undefined} onClick={closeout}>
                {saving ? "กำลังบันทึก…" : alreadyClosed ? "ปิดยอดแล้ว" : pending ? "ลองปิดยอดเดิม" : "ปิดยอด"}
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
