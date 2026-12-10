import Big from "big.js"

type Operator = "+" | "-" | "*" | "/"
type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"
export type CheckoutKey = Digit | Operator | "." | "=" | "%" | "sign" | "backspace" | "clear"
/** A closed bill pulled back for changes; closing the draft replaces it under the same bill number. */
export type EditingBill = { id: string; number: number; total: string }
type CheckoutAction = CheckoutKey | "add-group" | "clear-all" | { removeGroup: number } |
  { loadBill: EditingBill & { amounts: readonly string[]; formulas?: readonly string[] } }

type Term = { value: string; next: Operator }
type Working = {
  entry: string
  terms: readonly Term[]
  phase: "empty" | "entry" | "operator" | "result"
  expression: string
  error: string | null
  roundedResult?: string
}
// formulas[i] is how groups[i] was calculated (e.g. "120 × 3"), or "" for a plain amount.
type CheckoutState = {
  working: Working
  groups: readonly string[]
  formulas: readonly string[]
  editingBill?: EditingBill
}

const Decimal = Big()
Decimal.DP = 24
Decimal.RM = Decimal.roundHalfUp
const Cents = Big()
Cents.DP = 2
Cents.RM = Cents.roundHalfUp
const maxEntryDigits = 16
const maxTerms = 40
const symbols = { "+": "+", "-": "−", "*": "×", "/": "÷" } as const

const emptyWorking: Working = { entry: "0", terms: [], phase: "empty", expression: "", error: null }
export const initialCheckout: CheckoutState = { working: emptyWorking, groups: [], formulas: [] }

export function restoreCheckout(raw: string | null): CheckoutState {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<CheckoutState> | null
    const working = saved?.working
    const groups = saved?.groups
    const isAmount = (value: unknown) => typeof value === "string" && /^-?\d+(?:\.\d*)?$/.test(value)
    if (!working || !Array.isArray(groups) || !groups.every(isAmount) ||
        !isAmount(working.entry) || !["empty", "entry", "operator", "result"].includes(working.phase) ||
        typeof working.expression !== "string" || !(working.error === null || typeof working.error === "string") ||
        !Array.isArray(working.terms) || working.terms.length > maxTerms ||
        !working.terms.every((term) => term && isAmount(term.value) && Object.hasOwn(symbols, term.next)) ||
        (working.phase === "operator" && !working.terms.length)) return initialCheckout
    const roundedResult = typeof working.roundedResult === "string" && /^-?\d{1,17}\.\d{2}$/.test(working.roundedResult)
      ? working.roundedResult : undefined
    // Drafts saved before formulas existed keep their amounts and show no formula.
    const formulas = saved?.formulas
    const restored = Array.isArray(formulas) && formulas.length === groups.length &&
      formulas.every((formula) => typeof formula === "string") ? formulas : groups.map(() => "")
    const bill = saved?.editingBill
    const editingBill = bill && typeof bill.id === "string" && Number.isSafeInteger(bill.number) && bill.number > 0 &&
      typeof bill.total === "string" && /^-?\d{1,17}\.\d{2}$/.test(bill.total)
      ? { id: bill.id, number: bill.number, total: bill.total } : undefined
    return { working: { ...working, roundedResult }, groups, formulas: restored, editingBill }
  } catch {
    return initialCheckout
  }
}

export function groupDigits(value: string) {
  const [whole, fraction] = value.split(".")
  const formatted = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")
  return fraction === undefined ? formatted : formatted + "." + fraction
}

function expressionFor(terms: readonly Term[]) {
  return terms.map(({ value, next }) => groupDigits(value) + " " + symbols[next]).join(" ")
}

// The calculation behind an amount being added, without "=" ("" when it was typed as a plain number).
function formulaFor(working: Working) {
  if (working.phase === "result") return working.expression.replace(/ =$/, "")
  return working.terms.length ? expressionFor(working.terms) + " " + groupDigits(working.entry) : ""
}

function decimal(value: string) {
  return Decimal(value.endsWith(".") ? value.slice(0, -1) : value)
}

function evaluate(terms: readonly Term[], entry: string, rounding = Decimal): Big {
  let sum = Decimal(0)
  let sumDivisor = Decimal(1)
  let product = decimal(terms[0]?.value ?? entry)
  let divisor = Decimal(1)
  // Keep division exact until the result is displayed or rounded to satang.
  function addProduct() {
    sum = sum.times(divisor).plus(product.times(sumDivisor))
    sumDivisor = sumDivisor.times(divisor)
  }
  for (const [index, term] of terms.entries()) {
    const operand = decimal(terms[index + 1]?.value ?? entry)
    switch (term.next) {
      case "+":
      case "-":
        addProduct()
        product = term.next === "+" ? operand : operand.neg()
        divisor = Decimal(1)
        break
      case "*": product = product.times(operand); break
      case "/":
        if (operand.eq(0)) throw Error("หารด้วยศูนย์ไม่ได้")
        divisor = divisor.times(operand)
        break
    }
  }
  addProduct()
  if (sum.abs().gte(sumDivisor.abs().times("10000000000000000"))) throw Error("ผลลัพธ์มีขนาดใหญ่เกินไป")
  return rounding(sum).div(sumDivisor)
}

function calculationError(working: Working, issue: unknown): Working {
  return { ...working, error: issue instanceof Error ? issue.message : "คำนวณไม่ได้" }
}

function tryCalculation(working: Working, action: () => Working): Working {
  try {
    return action()
  } catch (issue) {
    return calculationError(working, issue)
  }
}

function hasEntry(working: Working) {
  return working.phase === "entry" || working.phase === "result"
}

function typeKey(working: Working, key: CheckoutKey): Working {
  if (key === "clear") return emptyWorking
  if (key === "backspace") {
    if (working.phase !== "entry") return working
    const shortened = working.entry.slice(0, -1)
    return { ...working, entry: shortened && shortened !== "-" ? shortened : "0", error: null }
  }
  if (key === "sign") {
    if (working.error) return { ...working, entry: "-0", phase: "entry", expression: "", error: null }
    const entry = working.phase === "operator" ? "0" : working.entry
    return {
      ...working, entry: entry.startsWith("-") ? entry.slice(1) : "-" + entry,
      phase: "entry", expression: "",
    }
  }
  if (key === "%") {
    if (!hasEntry(working) || working.error) return working
    return tryCalculation(working, () => {
      const ratio = decimal(working.entry).times("0.01")
      const last = working.terms.at(-1)
      const value = last && (last.next === "+" || last.next === "-")
        ? evaluate(working.terms.slice(0, -1), last.value).times(ratio)
        : ratio
      return { ...working, entry: value.round(Decimal.DP).toFixed(), phase: "entry", expression: "" }
    })
  }
  if (key === "=") {
    if (working.phase !== "entry" || working.error) return working
    return tryCalculation(working, () => ({
      ...emptyWorking, entry: evaluate(working.terms, working.entry).toFixed(), phase: "result",
      roundedResult: evaluate(working.terms, working.entry, Cents).toFixed(2),
      expression: working.terms.length ? expressionFor(working.terms) + " " + groupDigits(working.entry) + " =" : "",
    }))
  }
  if (key === "+" || key === "-" || key === "*" || key === "/") {
    if (working.error) return working
    if (working.phase === "empty") {
      return key === "-" ? { ...working, entry: "-0", phase: "entry" } : working
    }
    if (working.phase === "operator") {
      const last = working.terms[working.terms.length - 1]
      return { ...working, terms: [...working.terms.slice(0, -1), { ...last, next: key }] }
    }
    if (working.terms.at(-1)?.next === "/" && decimal(working.entry).eq(0)) {
      return { ...working, error: "หารด้วยศูนย์ไม่ได้" }
    }
    if (working.terms.length >= maxTerms) return { ...working, error: "รายการคำนวณยาวเกินไป กรุณาแบ่งเป็นอีกก้อน" }
    return { ...working, terms: [...working.terms, { value: working.entry, next: key }], phase: "operator", expression: "" }
  }

  const context = working.phase === "result" ? emptyWorking
    : working.error ? { ...working, entry: "0", error: null } : working
  const entry = context.phase === "entry" ? context.entry : "0"
  if (key === "." && entry.includes(".")) return context
  const negative = entry === "-0" ? "-" : ""
  const next = key !== "." && (entry === "0" || entry === "-0")
    ? negative + key
    : entry + key
  if (next.replace(/[^0-9]/g, "").length > maxEntryDigits) return context
  return { ...context, entry: next, phase: "entry", expression: "" }
}

// An edit emptied down to nothing is no longer that bill. Dropping the link keeps a new
// customer's bill from silently replacing an old (possibly paid) one.
function endEmptyEdit(state: CheckoutState): CheckoutState {
  if (!state.editingBill || state.groups.length || state.working.phase !== "empty") return state
  return { ...state, editingBill: undefined }
}

export function reduceCheckout(state: CheckoutState, action: CheckoutAction): CheckoutState {
  if (action === "clear-all") return initialCheckout
  if (typeof action === "object") {
    if ("loadBill" in action) {
      const { amounts, formulas, ...editingBill } = action.loadBill
      return {
        working: emptyWorking, groups: amounts, editingBill,
        formulas: formulas?.length === amounts.length ? formulas : amounts.map(() => ""),
      }
    }
    const { removeGroup } = action
    const keep = (_: string, index: number) => index !== removeGroup
    return endEmptyEdit({ ...state, groups: state.groups.filter(keep), formulas: state.formulas.filter(keep) })
  }
  const { working } = state
  if (action !== "add-group") {
    const next = typeKey(working, action)
    return next === working ? state : endEmptyEdit({ ...state, working: next })
  }
  if (!hasEntry(working) || working.error) return state
  try {
    const amount = working.phase === "result" && working.roundedResult !== undefined
      ? working.roundedResult : evaluate(working.terms, working.entry, Cents).toFixed(2)
    return {
      ...state, working: emptyWorking,
      groups: [...state.groups, amount], formulas: [...state.formulas, formulaFor(working)],
    }
  } catch (issue) {
    return { ...state, working: calculationError(working, issue) }
  }
}

export function checkoutTotal(amounts: readonly string[]) {
  return amounts.reduce((sum, amount) => sum.plus(amount), Decimal(0)).toFixed(2)
}

export function checkoutChange(total: string, received: string) {
  const difference = decimal(received).minus(total)
  return { amount: groupDigits(difference.abs().toFixed(2)), short: difference.lt(0) }
}

// The draft as it would be closed: the number still being typed counts as the last group.
function closeoutState(state: CheckoutState) {
  const { working, groups } = state
  if (working.error || working.phase === "operator") return null
  if (working.phase === "empty") return groups.length ? state : null
  const next = reduceCheckout(state, "add-group")
  return next.working.error ? null : next
}

export function closeoutAmounts(state: CheckoutState) {
  return closeoutState(state)?.groups ?? null
}

export function closeoutFormulas(state: CheckoutState) {
  return closeoutState(state)?.formulas ?? null
}

export function checkoutDisplay({ working, groups, formulas }: CheckoutState) {
  const prefix = expressionFor(working.terms)
  return {
    result: groupDigits(working.entry),
    expression: prefix || working.expression,
    canAdd: hasEntry(working) && !working.error,
    error: working.error,
    groups: groups.map(groupDigits),
    formulas,
    total: groupDigits(checkoutTotal(groups)),
  }
}
