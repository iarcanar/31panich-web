import { useEffect, useRef, type KeyboardEvent, type RefObject } from "react"
import { flushSync } from "react-dom"

export const catalogPhotoEndpoint = "/api/branch-32/catalog/photo"

const shiftedDigits = ")!@#$%^&*("
const usPunctuation: Record<string, string> = {
  Backquote: "`~", Minus: "-_", Equal: "=+", BracketLeft: "[{", BracketRight: "]}", Backslash: "\\|",
  Semicolon: ";:", Quote: "'\"", Comma: ",<", Period: ".>", Slash: "/?", Space: "  ",
}

function usKeyText(code: string, shift: boolean) {
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)
  if (digit) return shift && code.startsWith("Digit") ? shiftedDigits[Number(digit[1])] : digit[1]
  const letter = /^Key([A-Z])$/.exec(code)
  if (letter) return shift ? letter[1] : letter[1].toLowerCase()
  return usPunctuation[code]?.[shift ? 1 : 0] ?? null
}

// Barcode fields accept English only: when the keyboard layout is Thai, type the US character of the
// physical key instead, so scanner output stays correct whichever input language Windows is using.
export function englishBarcodeKey(event: KeyboardEvent<HTMLInputElement>, onValue: (value: string) => void) {
  if (event.ctrlKey || event.altKey || event.metaKey || event.nativeEvent.isComposing || Array.from(event.key).length !== 1) return
  const text = usKeyText(event.code, event.shiftKey)
  // Thai keys 2 and 3 type "/" and "-", so compare with the US key rather than only checking for ASCII.
  if (text ? event.key.toLowerCase() === text.toLowerCase() : /^[\x20-\x7E]$/.test(event.key)) return
  event.preventDefault()
  if (!text) return
  const input = event.currentTarget
  const end = input.selectionEnd ?? input.value.length
  input.setRangeText(text, input.selectionStart ?? end, end, "end")
  onValue(input.value)
}

// Select the code left in a focused box, so the next scan replaces it instead of being appended to it.
export function selectForNextScan(field: HTMLInputElement | null) {
  if (field && document.activeElement === field) field.select()
}

// Enter in a form field must never save: a scan fired into the wrong field ends with Enter.
// Move to the next field instead, so typing with Enter still flows.
export function enterMovesToNextField(event: KeyboardEvent<HTMLFormElement>) {
  const field = event.target
  if (event.key !== "Enter" || event.nativeEvent.isComposing || !(field instanceof HTMLInputElement) || field.type === "file") return
  event.preventDefault()
  const fields = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input:not([type=file]), select"))
    .filter((item) => !(item as HTMLInputElement).disabled && item.getClientRects().length > 0)
  fields[fields.indexOf(field) + 1]?.focus()
}

export async function catalogRequest<T>(query = "", method = "GET", body?: object): Promise<T> {
  const response = await fetch("/api/branch-32/catalog" + query, {
    method, cache: "no-store",
    ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")
  return result
}

export function catalogError(error: unknown) {
  return error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง"
}

// A USB/OTG scanner types into whatever has focus; on a phone that is usually nothing. Catch a scan that
// starts outside any field, bring up the barcode box (reveal), and continue the code inside it.
export function useScannerCapture(
  input: RefObject<HTMLInputElement | null>, enabled: boolean, onValue: (value: string) => void, reveal?: () => void,
) {
  const latest = useRef({ onValue, reveal })
  useEffect(() => { latest.current = { onValue, reveal } })
  useEffect(() => {
    if (!enabled) return
    let pending = ""
    let submit = false
    let frame = 0
    function deliver() {
      const field = input.current
      if (!field || field.disabled) {
        // The box can disappear while waiting (a lookup that finished opened a product): bring it back.
        if (!field) latest.current.reveal?.()
        frame = requestAnimationFrame(deliver)
        return
      }
      frame = 0
      flushSync(() => latest.current.onValue(pending))
      field.focus({ preventScroll: true })
      field.setSelectionRange(field.value.length, field.value.length)
      if (submit) setTimeout(() => field.form?.requestSubmit())
      pending = ""
      submit = false
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      const target = event.target
      // The page may focus the box as soon as it appears, while the scan is still arriving. Keep taking
      // those keys until the code is delivered, or the rest of the scan would land in the box and then be
      // overwritten by the first few characters held here.
      const midScan = pending !== "" && target === input.current
      if (!midScan && (event.defaultPrevented ||
        target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select")))) return
      if (event.key === "Enter") {
        if (pending) {
          event.preventDefault()
          submit = true
        }
        return
      }
      if (Array.from(event.key).length !== 1) return
      const text = usKeyText(event.code, event.shiftKey) ?? (/^[\x20-\x7E]$/.test(event.key) ? event.key : null)
      if (!text || (!pending && text === " ")) return
      event.preventDefault()
      // A finished scan still waiting for the box (e.g. disabled while a lookup runs) is replaced by the
      // next scan, so two codes never run together into one.
      if (submit) {
        pending = ""
        submit = false
      }
      pending += text
      if (!frame) {
        latest.current.reveal?.()
        frame = requestAnimationFrame(deliver)
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("keydown", onKeyDown)
      cancelAnimationFrame(frame)
    }
  }, [enabled, input])
}
