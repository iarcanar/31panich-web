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
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return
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
