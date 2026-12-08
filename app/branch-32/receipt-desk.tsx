"use client"

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import dynamic from "next/dynamic"
import Image from "next/image"
import Link from "next/link"
import {
  defaultReceiptReceiver,
  offsetReceiptDay,
  receiptDay,
  receiptKinds,
  receiptTotalMaxLength,
  type ReceiptKind,
  type Receipt,
  type ReceiptFields,
} from "@/lib/branch-32-types"
import ConfirmDelete from "./confirm-delete"
import CheckoutCalculator from "./checkout-calculator"
import { PhotoLightbox, PhotoTrigger } from "./photo-lightbox"
import {
  branchPhotoTypes, branchPhotoUrl, maxBranchSourceSize, uploadBranchPhoto, type SignedBranchPhoto,
} from "./desk-photo"
import MobileTray, { useDeskAppearance } from "./mobile-tray"
import type { DeskPane } from "./tray-icon"
import brandMark from "./brand-mark.webp"
import catDeskHero from "./cat-desk-hero.webp"
import s from "./receipt-desk.module.css"

const loadPanel = () => <p className={s.panelLoading} role="status">กำลังโหลด…</p>
const OpeningPanel = dynamic(() => import("./opening-panel"), { loading: loadPanel })
const DeskNotes = dynamic(() => import("./desk-notes"), { loading: loadPanel })
const pendingFields = ["create:", "kind:", "fields:", "photo:"] as const
const totalFormat = new Intl.NumberFormat("th-TH")

const longDate = new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Bangkok" })
function dateForBill(receipt: Receipt) {
  return receipt.date || receiptDay(new Date(receipt.createdAt))
}

const api = "/api/branch-32/receipts"
const authApi = "/api/branch-32/auth"
const accountApi = "/api/branch-32/account"
const paths = {
  plus: "M12 5v14M5 12h14",
  calculator: "M7 3h10a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm2 4h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01",
  camera:
    "M3 7h4l2-3h6l2 3h4v13H3z M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0",
  paper:
    "M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5-2 1.5-3-1.5L9 21l-2-1.5L5 21z M8.5 9h7m-7 4h5",
  upload: "M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6",
  down: "m6 9 6 6 6-6",
  previous: "m15 5-7 7 7 7",
  next: "m9 5 7 7-7 7",
  exit: "M10 4H4v16h6m4-13 5 5-5 5m-6-5h11",
  lock: "M6 10h12v10H6z M8 10V7a4 4 0 0 1 8 0v3",
  gear: "M10.3 3h3.4l.5 2.3 1.5.9 2.2-.7 1.7 2.9-1.7 1.6v1.8l1.7 1.6-1.7 2.9-2.2-.7-1.5.9-.5 2.3h-3.4l-.5-2.3-1.5-.9-2.2.7-1.7-2.9 1.7-1.6V10L4.4 8.4l1.7-2.9 2.2.7 1.5-.9z M14.5 11a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z",
  close: "M6 6l12 12M18 6 6 18",
  arrow: "M4 12h15m-6-6 6 6-6 6",
  check: "m5 12 4 4L19 6",
  scan: "M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5m3-3h12",
}
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
function Scanner() {
  return (
    <div className={s.scanner} aria-hidden="true">
      <div className={s.glass}>
        <i />
        <i />
        <i />
        <i />
        <div className={s.paper}>
          <b />
          <span />
          <span />
          <span />
          <em />
        </div>
        <div className={s.beam} />
      </div>
    </div>
  )
}
function Frame({
  children,
  account,
  workspace = false,
}: {
  children: ReactNode
  account?: ReactNode
  workspace?: boolean
}) {
  const [pane, setPane] = useState<DeskPane>("receipts")
  const [visited, setVisited] = useState<Set<DeskPane>>(new Set(["receipts"]))
  const [wide, setWide] = useState(false)
  const positions = useRef<Record<DeskPane, number>>({ receipts: 0, opening: 0, notes: 0 })
  const restoreScroll = useRef<number | null>(null)
  const appearance = useDeskAppearance()

  useEffect(() => {
    if (!workspace) return
    const media = window.matchMedia("(min-width: 760px)")
    const update = () => {
      setWide(media.matches)
      if (media.matches) setVisited(new Set(["receipts", "opening", "notes"]))
    }
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [workspace])
  useLayoutEffect(() => {
    if (restoreScroll.current === null) return
    window.scrollTo({ top: restoreScroll.current, behavior: "instant" })
    restoreScroll.current = null
  }, [pane])

  function selectPane(next: DeskPane) {
    if (next === pane) return
    if (document.activeElement instanceof HTMLElement &&
        document.activeElement.closest("[data-current=true]")) document.activeElement.blur()
    positions.current[pane] = window.scrollY
    restoreScroll.current = positions.current[next]
    setVisited((previous) => previous.has(next) ? previous : new Set([...previous, next]))
    setPane(next)
  }
  return (
    <main
      className={s.shell}
      data-branch-theme={appearance.theme}
      data-branch-font={appearance.font}
      data-workspace={workspace}
    >
      <PhotoLightbox>
        <div className={workspace ? s.deskWrap : s.wrap}>
          <header className={s.bar}>
            <div className={s.brand}>
              <Image src={brandMark} alt="" width={34} height={34} unoptimized className={s.mark} />
              32พานิช
            </div>
            {account}
          </header>
          {workspace ? (
            <div className={s.deskLayout}>
              <div id="desk-pane-opening" className={s.pane} data-current={pane === "opening"}>
                {visited.has("opening") && <OpeningPanel active={wide || pane === "opening"} />}
              </div>
              <div id="desk-pane-receipts" className={s.receiptColumn} data-current={pane === "receipts"}>
                {children}
              </div>
              <div id="desk-pane-notes" className={s.pane} data-current={pane === "notes"}>
                {visited.has("notes") && <DeskNotes active={wide || pane === "notes"} />}
              </div>
            </div>
          ) : children}
          {workspace && <MobileTray pane={pane} onPane={selectPane} appearance={appearance} />}
        </div>
      </PhotoLightbox>
    </main>
  )
}
async function request<T>(
  url: string,
  method: string,
  body: object,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(20000) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")
  return data as T
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "เกิดข้อผิดพลาด กรุณาลองอีกครั้ง"
}

function AccountSettings() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [username, setUsername] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState("")

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError("")
    try {
      if (username === null) {
        const next = await request<{ username: string }>(accountApi, "POST", { code: data.get("code") })
        setUsername(next.username)
      } else {
        await request(accountApi, "PATCH", { username: data.get("username"), password: data.get("password") })
        setSaved(true)
      }
    } catch (issue) {
      const text = message(issue)
      if (text === "กรุณายืนยันรหัสอีกครั้ง") setUsername(null)
      setError(text)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={s.accountGear} aria-label="ตั้งค่าบัญชี" title="ตั้งค่าบัญชี" onClick={() => dialog.current?.showModal()}>
        <Icon name="gear" />
      </button>
      <dialog
        ref={dialog}
        className={`${s.kindDialog} ${s.accountDialog}`}
        aria-labelledby="account-title"
        onCancel={(event) => { if (busy) event.preventDefault() }}
        onClose={(event) => {
          event.currentTarget.querySelector("form")?.reset()
          setUsername(null)
          setSaved(false)
          setError("")
        }}
      >
        <header className={s.accountHeading}>
          <div className={s.accountMark}><Icon name={saved ? "check" : username === null ? "lock" : "gear"} /></div>
          <h2 id="account-title">ตั้งค่าบัญชี</h2>
          <button type="button" className={s.accountClose} autoFocus aria-label="ปิดตั้งค่าบัญชี" disabled={busy} onClick={() => dialog.current?.close()}>
            <Icon name="close" />
          </button>
        </header>
        {saved ? (
          <div className={s.fields}>
            <p role="status">บันทึกบัญชีแล้ว ใช้ข้อมูลใหม่ในการเข้าสู่ระบบครั้งถัดไป</p>
            <button type="button" className={s.primary} autoFocus onClick={() => dialog.current?.close()}>เสร็จสิ้น</button>
          </div>
        ) : (
          <form key={username === null ? "verify" : "edit"} className={s.fields} onSubmit={submit}>
            {username === null ? (
              <label>
                รหัสยืนยัน 6 หลัก
                <input className={s.accountCode} name="code" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} required />
              </label>
            ) : (
              <>
                <label>
                  ชื่อผู้ใช้
                  <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} defaultValue={username} maxLength={80} required />
                </label>
                <label>
                  รหัสผ่านใหม่
                  <input name="password" type="password" autoComplete="new-password" minLength={4} maxLength={128} placeholder="เว้นว่างเพื่อใช้รหัสเดิม" />
                </label>
              </>
            )}
            {error && <p role="alert" className={s.error}>{error}</p>}
            <button className={s.primary} disabled={busy}>
              {busy ? "กำลังดำเนินการ…" : username === null ? "ยืนยัน" : "บันทึก"}
            </button>
          </form>
        )}
      </dialog>
    </>
  )
}

function Login() {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError("")
    try {
      await request(authApi, "POST", {
        username: data.get("username"),
        password: data.get("password"),
      })
      router.refresh()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return (
    <Frame
      account={
        <span className={s.private}>
          <Icon name="lock" /> สำหรับพนักงาน
        </span>
      }
    >
      <section className={s.login}>
        <div className={s.loginArt}>
          <Scanner />
        </div>
        <div className={s.loginBody}>
          <div className={s.eyebrow}>
            <i /> ระบบรับบิลลูกค้า
          </div>
          <h1>
            โต๊ะรับบิล<span>.</span>
          </h1>
          <p>เข้าสู่ระบบด้วยบัญชีพนักงานเพื่อจัดการบิลของ 32พานิช</p>
          <form onSubmit={submit}>
            <label>
              ชื่อผู้ใช้
              <input name="username" autoComplete="username" required />
            </label>
            <label>
              รหัสผ่าน
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
              />
            </label>
            {error && (
              <p role="alert" className={s.error}>
                {error}
              </p>
            )}
            <button className={s.primary} disabled={busy}>
              {busy ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"} <Icon name="arrow" />
            </button>
          </form>
        </div>
      </section>
    </Frame>
  )
}
type PhotoUpload = {
  file: File
  asset?: SignedBranchPhoto
}

function Photo({
  receipt,
  update,
  ensureCreated,
  reportPending,
}: {
  receipt: Receipt
  update: (r: Receipt) => void
  ensureCreated: (id: string) => Promise<void>
  reportPending: (id: string, pending: boolean) => void
}) {
  const camera = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLInputElement>(null),
    confirmedImage = useRef<HTMLImageElement>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [drag, setDrag] = useState(false)
  const [preview, setPreview] = useState<{ url: string; attached?: string } | null>(null)
  const pendingUpload = useRef<PhotoUpload | null>(null)
  const locking = useRef(false)
  const previewUrl = preview?.url

  useEffect(() => () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl)
  }, [previewUrl])

  useEffect(() => {
    const img = confirmedImage.current
    if (preview?.attached === receipt.imageId && img?.complete && img.naturalWidth) setPreview(null)
  }, [preview?.attached, receipt.imageId])

  function choosePhoto(file?: File) {
    if (!file || locking.current) return
    if (file.size > maxBranchSourceSize) {
      setError("กรุณาเลือกภาพขนาดไม่เกิน 25 MB")
      return
    }
    pendingUpload.current = { file }
    setPreview({ url: URL.createObjectURL(file) })
    reportPending(receipt.id, true)
    void upload()
  }
  async function upload() {
    const prepared = pendingUpload.current
    if (!prepared || locking.current) return
    locking.current = true
    setError("")
    setBusy(true)
    try {
      await ensureCreated(receipt.id)
      if (!prepared.asset) {
        prepared.asset = await uploadBranchPhoto(api + "/photo", receipt.id, prepared.file)
      }
      const { receipt: next } = await request<{ receipt: Receipt }>(
        api + "/photo",
        "PATCH",
        { id: receipt.id, ...prepared.asset },
      )
      pendingUpload.current = null
      reportPending(receipt.id, false)
      setPreview((current) => current && { ...current, attached: next.imageId })
      update(next)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      locking.current = false
    }
  }
  const url = branchPhotoUrl(api + "/photo", receipt.id, receipt.imageId)
  return (
    <div className={s.photo}>
      <h3>
        <Icon name="scan" /> ภาพต้นฉบับ
      </h3>
      <div
        className={s.drop}
        data-empty={!receipt.imageId && !preview}
        data-drag={drag}
        onDragOver={(e) => {
          e.preventDefault()
          setDrag(true)
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          choosePhoto(e.dataTransfer.files[0])
        }}
      >
        {receipt.imageId || preview ? (
          <PhotoTrigger src={preview?.url || url} label="ภาพบิล">
            {receipt.imageId && (
              <img
                ref={confirmedImage}
                alt={preview ? "" : "เปิดภาพบิลขนาดเต็ม"}
                src={url}
                loading="lazy"
                onLoad={() => {
                  if (preview?.attached === receipt.imageId) setPreview(null)
                }}
              />
            )}
            {preview && (
              <img
                className={receipt.imageId ? s.localPreview : undefined}
                alt="เปิดตัวอย่างภาพบิล"
                src={preview.url}
                onError={() => setPreview(null)}
              />
            )}
          </PhotoTrigger>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => camera.current?.click()}
          >
            <Icon name="camera" />
            <strong>{busy ? "กำลังอัปโหลด…" : "แตะเพื่อถ่ายภาพบิล"}</strong>
            <small>หรือลากภาพมาวางที่นี่</small>
          </button>
        )}
      </div>
      <div className={s.tools}>
        <button disabled={busy} onClick={() => camera.current?.click()}>
          <Icon name="camera" /> ถ่ายภาพ
        </button>
        <button disabled={busy} onClick={() => picker.current?.click()}>
          <Icon name="upload" /> เลือกภาพ
        </button>
      </div>
      <input
        ref={camera}
        type="file"
        hidden
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          choosePhoto(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      <input
        ref={picker}
        type="file"
        hidden
        accept={branchPhotoTypes}
        onChange={(e) => {
          choosePhoto(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      {busy && <small role="status">กำลังซิงก์ภาพ…</small>}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {!busy && pendingUpload.current && (
        <div className={s.tools}>
          <button onClick={upload}>ลองอัปโหลดอีกครั้ง</button>
          <button onClick={() => {
            pendingUpload.current = null
            reportPending(receipt.id, false)
            setPreview(null)
            setError("")
          }}>ยกเลิกภาพนี้</button>
        </div>
      )}
    </div>
  )
}
function nameKey(name: string) {
  return name.trim().normalize("NFC").toLocaleLowerCase("th-TH")
}

function parseTotalInput(value: string) {
  const latin = value.replace(/[๐-๙]/g, (digit) => String(digit.charCodeAt(0) - "๐".charCodeAt(0)))
  if (!/^(?:[0-9]*|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(latin)) return null
  const total = latin.replaceAll(",", "").replace(/^0+(?=[0-9])/, "")
  return total.length <= receiptTotalMaxLength ? total : null
}

function Editor({
  receipt,
  technicianNames,
  update,
  reportDraft,
  reportPhotoPending,
  ensureCreated,
  followDate,
  changeKind,
  finish,
}: {
  receipt: Receipt
  technicianNames: string[]
  update: (r: Receipt) => void
  changeKind: () => void
  reportDraft: (id: string, draft: Partial<ReceiptFields>) => void
  reportPhotoPending: (id: string, pending: boolean) => void
  ensureCreated: (id: string) => Promise<void>
  followDate: (receipt: Receipt) => void
  finish: (restoreKeyboardFocus: boolean) => Promise<void>
}) {
  const [draft, setDraft] = useState<Partial<ReceiptFields>>({})
  const [suggestNames, setSuggestNames] = useState(false)
  const [finishing, setFinishing] = useState(false)
  const [totalError, setTotalError] = useState(false)
  const pending = useRef<Partial<ReceiptFields>>({})
  const saving = useRef<Promise<boolean> | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [state, setState] = useState(""),
    [error, setError] = useState("")
  useEffect(() => () => clearTimeout(timer.current), [])
  function publishDraft() {
    const snapshot = { ...pending.current }
    setDraft(snapshot)
    reportDraft(receipt.id, snapshot)
  }
  function flush(): Promise<boolean> {
    clearTimeout(timer.current)
    if (saving.current) return saving.current
    if (!Object.keys(pending.current).length) return Promise.resolve(true)
    setState("กำลังบันทึก…")
    setError("")
    const sent = { ...pending.current }
    const save = async () => {
      try {
        await ensureCreated(receipt.id)
        const { receipt: next } = await request<{ receipt: Receipt }>(
          api,
          "PATCH",
          { id: receipt.id, fields: sent },
        )
        update(next)
        if (sent.date !== undefined) followDate(next)
        for (const key of Object.keys(sent) as (keyof ReceiptFields)[]) {
          if (pending.current[key] === sent[key]) delete pending.current[key]
        }
        publishDraft()
        if (!Object.keys(pending.current).length) setState("บันทึกแล้ว")
        return true
      } catch (e) {
        setError(message(e))
        setState("ยังไม่ได้บันทึก")
        return false
      }
    }
    saving.current = save().then((ok) => {
      saving.current = null
      return ok && Object.keys(pending.current).length ? flush() : ok
    })
    return saving.current
  }
  async function finishEdit(restoreKeyboardFocus: boolean) {
    if (finishing || totalError) return
    setFinishing(true)
    try {
      if (await flush()) await finish(restoreKeyboardFocus)
    } catch (issue) {
      setError(message(issue))
    } finally {
      setFinishing(false)
    }
  }
  function edit(key: keyof ReceiptFields, value: string) {
    pending.current[key] = value
    publishDraft()
    setState("รอบันทึก")
    setError("")
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 650)
  }
  const fields = { ...receipt, ...draft }
  const partyLabel =
    receipt.kind === "supplier" ? "ชื่อซัพพลายเออร์" : "ชื่อช่าง / ลูกค้า"
  const query = nameKey(fields.customer)
  const matchingNames = suggestNames && receipt.kind === "cash" && query
    ? technicianNames.filter((name) => {
        const key = nameKey(name)
        return key !== query && key.includes(query)
      }).slice(0, 6)
    : []
  return (
    <div className={s.editor}>
      <Photo
        receipt={receipt}
        update={update}
        ensureCreated={ensureCreated}
        reportPending={reportPhotoPending}
      />
      <div className={s.fields}>
        <button className={s.kindEdit} type="button" onClick={changeKind}>
          เปลี่ยนประเภทบิล
        </button>
        <div
          onBlur={(event) => {
            if (event.currentTarget.contains(event.relatedTarget)) return
            setSuggestNames(false)
            void flush()
          }}
        >
          <label>
            {partyLabel}
            <input
              maxLength={180}
              value={fields.customer}
              placeholder={"ระบุ" + partyLabel}
              autoComplete="off"
              onFocus={() => setSuggestNames(true)}
              onChange={(event) => {
                setSuggestNames(true)
                edit("customer", event.target.value)
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSuggestNames(false)
              }}
            />
          </label>
          {matchingNames.length > 0 && (
            <ul className={s.nameSuggestions} aria-label="ชื่อช่างที่เคยบันทึก">
              {matchingNames.map((name) => (
                <li key={name}>
                  <button type="button" onClick={() => {
                    edit("customer", name)
                    setSuggestNames(false)
                    void flush()
                  }}>{name}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className={s.totalEntry}>
          <label>
            ยอดรวม (บาท)
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="done"
              autoComplete="off"
              placeholder="0"
              value={fields.total}
              aria-invalid={totalError || undefined}
              aria-describedby={totalError ? "total-error-" + receipt.id : undefined}
              onChange={(event) => {
                const total = parseTotalInput(event.target.value)
                setTotalError(total === null)
                if (total !== null) edit("total", total)
              }}
              onBlur={flush}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return
                event.preventDefault()
                void finishEdit(window.matchMedia("(pointer: fine)").matches)
              }}
            />
          </label>
          <button type="button" className={s.primary} onClick={(event) => void finishEdit(event.detail === 0)} disabled={finishing || totalError}>
            {finishing ? "กำลังบันทึก…" : "บันทึกบิล"}
          </button>
          {totalError && (
            <p id={"total-error-" + receipt.id} className={s.error} role="alert">
              กรอกยอดรวมเป็นตัวเลขเต็มบาทไม่เกิน 12 หลัก
            </p>
          )}
        </div>
        <div className={s.pair}>
          <label>
            {receipt.kind === "supplier" ? "วันที่วางบิล" : "วันที่ในบิล"}
            <input
              type="date"
              value={fields.date}
              onChange={(e) => edit("date", e.target.value)}
              onBlur={flush}
            />
          </label>
          <label>
            ผู้เซ็นรับ
            <input
              maxLength={120}
              value={fields.receiver}
              onChange={(e) => edit("receiver", e.target.value)}
              onBlur={flush}
            />
          </label>
        </div>
        <label>
          ข้อความจากบิล
          <textarea
            maxLength={40000}
            rows={4}
            value={fields.text}
            onChange={(e) => edit("text", e.target.value)}
            onBlur={flush}
            placeholder="พิมพ์ข้อความจากบิล (ถ้ามี)"
          />
        </label>
        <label className={s.note}>
          <span>โน้ต</span>
          <span className={s.noteInput}>
            <span aria-hidden="true">{(fields.notes || "") + "\u200b"}</span>
            <textarea
              rows={1}
              maxLength={8000}
              aria-label="โน้ต"
              placeholder="เพิ่มโน้ต…"
              value={fields.notes || ""}
              onChange={(e) => edit("notes", e.target.value)}
              onBlur={flush}
            />
          </span>
        </label>
        <div className={s.save}>
          <span role="status">{state || "บันทึกอัตโนมัติ"}</span>
          <button type="button" onClick={(event) => void finishEdit(event.detail === 0)} disabled={finishing || totalError}>
            <Icon name="check" />
            เสร็จสิ้น
          </button>
        </div>
        {error && (
          <p role="alert" className={s.error}>
            {error}
          </p>
        )}
      </div>
    </div>
  )
}
function merge(current: Receipt[], incoming: Receipt[]) {
  const next = new Map(current.map((r) => [r.id, r]))
  for (const r of incoming) {
    const prev = next.get(r.id)
    if (!prev || prev.updatedAt <= r.updatedAt) next.set(r.id, r)
  }
  return [...next.values()].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  )
}

type ReceiptSummaryDraft = Partial<Pick<ReceiptFields, "customer" | "receiver">>

type PendingWrite = { error?: string }
type PendingKind = PendingWrite & { kind: ReceiptKind }

function withoutKey<T>(record: Record<string, T>, key: string) {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

function Workspace({ userName, userId }: { userName: string; userId: string }) {
  const router = useRouter()
  const [checkoutOpen, setCheckoutOpen] = useState<boolean | null>(null)
  const pauseReceiptSync = checkoutOpen === true
  const receiptVersion = useRef("")
  const [rows, setRows] = useState<Receipt[]>([]),
    [open, setOpen] = useState(""),
    [editing, setEditing] = useState<Set<string>>(new Set())
  const openReceiptId = useRef(open)
  const [today, setToday] = useState(() => receiptDay())
  const lastToday = useRef(today)
  const [dateChoice, setDateChoice] = useState<string | null>(null)
  const day = dateChoice ?? today
  const before = offsetReceiptDay(day, -1)
  const after = offsetReceiptDay(day, 1)
  const inDay = useMemo(() => new Set(rows.filter((row) => dateForBill(row) === day).map((row) => row.id)), [rows, day])
  const technicianNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const receipt of rows) {
      const name = receipt.customer.trim()
      const key = nameKey(name)
      if (receipt.kind !== "supplier" && receipt.updatedAt && key && !names.has(key)) {
        names.set(key, name)
      }
    }
    return [...names.values()]
  }, [rows])
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [syncError, setSyncError] = useState(false)
  const [creation, setCreation] = useState<Record<string, PendingWrite>>({})
  const [kindChanges, setKindChanges] = useState<Record<string, PendingKind>>({})
  const [drafts, setDrafts] = useState<Record<string, ReceiptSummaryDraft>>({})
  const [signingOut, setSigningOut] = useState(false),
    [refresh, setRefresh] = useState(0)
  const chooser = useRef<HTMLDialogElement>(null)
  const [kindTarget, setKindTarget] = useState<Receipt | null>(null)
  const dialogReceipt = kindTarget && rows.find((row) => row.id === kindTarget.id)
  const [deleting, setDeleting] = useState("")
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null)
  const deleted = useRef(new Set<string>())
  const unconfirmed = useRef(new Map<string, { kind: ReceiptKind; date: string }>())
  const createJobs = useRef(new Map<string, Promise<void>>())
  const kindJobs = useRef(new Map<string, Promise<void>>())
  const unsaved = useRef(new Set<string>())
  useLayoutEffect(() => { openReceiptId.current = open }, [open])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function refreshToday() {
      clearTimeout(timer)
      const now = new Date()
      const current = receiptDay(now)
      const previous = lastToday.current
      if (previous !== current && openReceiptId.current) setDateChoice((selected) => selected ?? previous)
      lastToday.current = current
      setToday(current)
      const midnight = Date.parse(offsetReceiptDay(current, 1) + "T00:00:00+07:00")
      timer = setTimeout(refreshToday, Math.max(100, midnight - now.getTime() + 100))
    }
    refreshToday()
    document.addEventListener("visibilitychange", refreshToday)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", refreshToday)
    }
  }, [])
  useEffect(() => {
    function unload(event: BeforeUnloadEvent) {
      if (unsaved.current.size) {
        event.preventDefault()
        event.returnValue = ""
      }
    }
    window.addEventListener("beforeunload", unload)
    return () => window.removeEventListener("beforeunload", unload)
  }, [])
  useEffect(() => {
    if (pauseReceiptSync) return
    const controller = new AbortController()
    let active = true,
      running = false,
      queued = false,
      source: EventSource | null = null,
      firstRead: ReturnType<typeof setTimeout> | undefined,
      connected = false
    async function load() {
      if (!active || document.hidden) return
      if (running) {
        queued = true
        return
      }
      running = true
      try {
        const since = receiptVersion.current
        const res = await fetch(
          api + (since ? "?since=" + encodeURIComponent(since) : ""),
          { cache: "no-store", signal: controller.signal },
        )
        if (res.status !== 304) {
          if (!res.ok) throw Error()
          const data = (await res.json()) as {
            receipts: Receipt[]
            deletedIds?: string[]
            updatedAt: string
          }
          if (active) {
            recordDeletions(data.deletedIds ?? [])
            setRows((prev) => merge(prev, data.receipts).filter((row) => !deleted.current.has(row.id)))
            receiptVersion.current = data.updatedAt
          }
        }
        if (active) setSyncError(false)
      } catch {
        if (active) setSyncError(true)
      } finally {
        running = false
        if (active) setLoading(false)
        if (queued) {
          queued = false
          void load()
        }
      }
    }
    function visible() {
      if (document.hidden) {
        clearTimeout(firstRead)
        source?.close()
        source = null
        return
      }
      if (typeof EventSource === "undefined") {
        void load()
        return
      }
      if (source) return
      source = new EventSource("/api/branch-32/events")
      const refreshOpening = () => window.dispatchEvent(new Event("branch-32:opening"))
      const refreshNotes = () => window.dispatchEvent(new Event("branch-32:notes"))
      source.onopen = () => {
        if (connected) {
          refreshOpening()
          refreshNotes()
        }
        connected = true
      }
      let awaitingSubscription = true
      source.addEventListener("change", () => {
        clearTimeout(firstRead)
        if (awaitingSubscription) {
          awaitingSubscription = false
          refreshOpening()
          refreshNotes()
        }
        void load()
      })
      source.addEventListener("opening", refreshOpening)
      source.addEventListener("notes", refreshNotes)
      // An initial change is sent after subscription. Keep loading available if it is slow.
      firstRead = setTimeout(load, 180)
    }
    visible()
    const interval = setInterval(() => {
      if (source?.readyState !== 1) {
        void load()
        if (!document.hidden) window.dispatchEvent(new Event("branch-32:notes"))
      }
    }, 9000)
    window.addEventListener("focus", visible)
    document.addEventListener("visibilitychange", visible)
    return () => {
      active = false
      controller.abort()
      clearTimeout(firstRead)
      source?.close()
      clearInterval(interval)
      window.removeEventListener("focus", visible)
      document.removeEventListener("visibilitychange", visible)
    }
  }, [refresh, pauseReceiptSync])
  function update(r: Receipt) {
    setRows((prev) => deleted.current.has(r.id) ? prev : merge(prev, [r]))
  }
  function recordDeletions(ids: string[]) {
    const received = ids.filter((id) => !deleted.current.has(id))
    if (!received.length) return
    for (const id of received) {
      deleted.current.add(id)
      unconfirmed.current.delete(id)
      for (const prefix of pendingFields) markUnsaved(prefix + id, false)
    }
    setOpen((previous) => deleted.current.has(previous) ? "" : previous)
    setEditing((previous) => new Set([...previous].filter((id) => !deleted.current.has(id))))
    setDrafts((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !deleted.current.has(id))))
  }
  async function deleteReceipt(receipt: Receipt) {
    if (deleting) return
    const id = receipt.id
    if (pendingFields.some((prefix) => unsaved.current.has(prefix + id))) {
      setDeleteError({ id, message: "กรุณารอให้บิลซิงก์เสร็จก่อนลบ" })
      return
    }
    setDeleting(id)
    setDeleteError(null)
    try {
      await request(api, "DELETE", { id, expectedUpdatedAt: receipt.updatedAt })
      recordDeletions([id])
      setRows((previous) => previous.filter((row) => row.id !== id))
      if (dialogReceipt?.id === id) chooser.current?.close()
    } catch (error) {
      setDeleteError({ id, message: message(error) })
    } finally {
      setDeleting("")
    }
  }
  function selectDay(next: string) {
    setDateChoice(next === today ? null : next)
    setOpen("")
  }
  function followDate(receipt: Receipt) {
    if (openReceiptId.current !== receipt.id) return
    const next = dateForBill(receipt)
    setDateChoice(next === today ? null : next)
  }
  function toggle(id: string) {
    setOpen((prev) => (prev === id ? "" : id))
  }
  function chooseKind(receipt: Receipt) {
    setKindTarget(receipt)
    chooser.current?.showModal()
  }
  function markUnsaved(key: string, value: boolean) {
    if (value) unsaved.current.add(key)
    else unsaved.current.delete(key)
  }
  function reportDraft(id: string, fields: Partial<ReceiptFields>) {
    if (deleted.current.has(id)) return
    const hasFields = Object.keys(fields).length > 0
    markUnsaved("fields:" + id, hasFields)
    const { customer, receiver } = fields
    setDrafts((previous) => {
      if (customer === undefined && receiver === undefined) return withoutKey(previous, id)
      const summary = previous[id]
      if (summary?.customer === customer && summary?.receiver === receiver) return previous
      return { ...previous, [id]: { customer, receiver } }
    })
  }
  function openReceipt(id: string) {
    setEditing((prev) => prev.has(id) ? prev : new Set([...prev, id]))
    setOpen(id)
    requestAnimationFrame(() => document.getElementById("summary-" + id)?.focus())
  }
  async function finishReceipt(id: string, restoreKeyboardFocus: boolean) {
    await ensureCreated(id)
    if (pendingFields.some((prefix) => unsaved.current.has(prefix + id))) {
      throw Error("บิลยังซิงก์ไม่เสร็จ กรุณารอหรือกดลองซิงก์อีกครั้ง")
    }
    setEditing((previous) => new Set([...previous].filter((entry) => entry !== id)))
    if (openReceiptId.current === id) {
      setOpen("")
      if (restoreKeyboardFocus) {
        requestAnimationFrame(() => document.getElementById("edit-" + id)?.focus({ preventScroll: true }))
      }
    }
  }
  function ensureCreated(id: string): Promise<void> {
    const draft = unconfirmed.current.get(id)
    if (!draft) return Promise.resolve()
    const active = createJobs.current.get(id)
    if (active) return active
    setCreation((prev) => ({ ...prev, [id]: {} }))
    const job = request<{ receipt: Receipt }>(api, "POST", { id, ...draft })
      .then(({ receipt }) => {
        update(receipt)
        unconfirmed.current.delete(id)
        markUnsaved("create:" + id, false)
        setCreation((prev) => withoutKey(prev, id))
      })
      .catch((e) => {
        setCreation((prev) => ({ ...prev, [id]: { error: message(e) } }))
        throw e
      })
      .finally(() => createJobs.current.delete(id))
      .then(() => undefined)
    createJobs.current.set(id, job)
    return job
  }
  function add(kind: ReceiptKind) {
    const id = crypto.randomUUID()
    const now = new Date()
    const date = dateChoice ?? receiptDay(now)
    unconfirmed.current.set(id, { kind, date })
    markUnsaved("create:" + id, true)
    setError("")
    update({
      id, kind, date, customer: "", total: "", receiver: defaultReceiptReceiver, text: "",
      notes: "", imageId: "", createdAt: now.toISOString(), updatedAt: "",
    })
    openReceipt(id)
    void ensureCreated(id).catch(() => {})
  }
  function changeKind(id: string, kind: ReceiptKind) {
    markUnsaved("kind:" + id, true)
    setKindChanges((prev) => ({ ...prev, [id]: { kind } }))
    const earlier = kindJobs.current.get(id) ?? Promise.resolve()
    const job: Promise<void> = earlier.then(async () => {
      try {
        await ensureCreated(id)
        const { receipt } = await request<{ receipt: Receipt }>(api, "PATCH", { id, kind })
        update(receipt)
        if (kindJobs.current.get(id) === job) {
          markUnsaved("kind:" + id, false)
          setKindChanges((prev) => withoutKey(prev, id))
        }
      } catch (e) {
        if (kindJobs.current.get(id) === job) {
          setKindChanges((prev) => ({ ...prev, [id]: { kind, error: message(e) } }))
        }
      } finally {
        if (kindJobs.current.get(id) === job) kindJobs.current.delete(id)
      }
    })
    kindJobs.current.set(id, job)
  }
  function selectKind(kind: ReceiptKind) {
    if (!kindTarget) return
    chooser.current?.close()
    openReceipt(kindTarget.id)
    if (kindTarget.kind !== kind || kindChanges[kindTarget.id]?.error) {
      changeKind(kindTarget.id, kind)
    }
  }
  async function logout() {
    if (unsaved.current.size) {
      setError("กรุณารอให้การแก้ไขบันทึกสำเร็จก่อนออกจากระบบ")
      return
    }
    setSigningOut(true)
    setError("")
    try {
      await request(authApi, "POST", { action: "logout" })
      router.refresh()
    } catch {
      setError("ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง")
      setSigningOut(false)
    }
  }
  return (
    <Frame
      workspace
      account={
        <div className={s.account}>
          <span>{userName}</span>
          <AccountSettings />
          <button
            onClick={logout}
            disabled={signingOut}
            aria-label="ออกจากระบบ"
            title="ออกจากระบบ"
          >
            <Icon name="exit" />
          </button>
        </div>
      }
    >
      <nav className={s.dateBar} aria-label="เลือกวันที่บิล">
        <button type="button" aria-label="วันก่อนหน้า" disabled={before === day} onClick={() => selectDay(before)}>
          <Icon name="previous" />
        </button>
        <div className={s.dateHeading}>
          <time dateTime={day} aria-live="polite">
            <span key={day}>{longDate.format(new Date(day + "T12:00:00+07:00"))}</span>
          </time>
          {day === today ? <small>วันนี้</small> : (
            <button type="button" onClick={() => selectDay(today)}>กลับมาวันนี้</button>
          )}
        </div>
        <button type="button" aria-label="วันถัดไป" disabled={after === day} onClick={() => selectDay(after)}>
          <Icon name="next" />
        </button>
      </nav>
      <section className={s.hero}>
        <div>
          <h1>
            โต๊ะรับบิล<span>.</span>
          </h1>
          <div className={s.createActions} role="group" aria-label="งานโต๊ะรับบิล">
            <button type="button" className={s.primary} onClick={() => add("cash")}><Icon name="plus" />บิลร้าน32</button>
            <button type="button" className={s.secondaryCreate} onClick={() => add("supplier")}><Icon name="plus" />ใบวางบิล</button>
            <button
              type="button"
              className={s.calculatorAction}
              aria-label="คิดเงิน"
              title="คิดเงิน"
              aria-haspopup="dialog"
              onClick={() => setCheckoutOpen(true)}
            >
              <Icon name="calculator" />
            </button>
          </div>
          <Link href="/branch-32/c1" prefetch={false} className={s.catalogLink}>C1 เพิ่มข้อมูลสินค้า</Link>
        </div>
        <Image src={catDeskHero} alt="" loading="eager" unoptimized className={s.heroArt} />
      </section>
      {checkoutOpen !== null && (
        <CheckoutCalculator
          key={userId}
          storageKey={"branch32.checkout:v1:" + userId}
          open={checkoutOpen}
          onClose={() => setCheckoutOpen(false)}
        />
      )}
      {error && (
        <p className={s.error} role="alert">
          {error}
        </p>
      )}
      <dialog
        ref={chooser}
        className={s.kindDialog}
        aria-labelledby="kind-title"
      >
        <h2 id="kind-title">เลือกประเภทบิล</h2>
        {(["cash", "supplier"] as const).map((kind) => (
          <button
            key={kind}
            className={s.kindOption}
            type="button"
            onClick={() => selectKind(kind)}
          >
            <span className={s.cardIcon}>
              <Icon name={kind === "cash" ? "paper" : "upload"} />
            </span>
            <span>
              <strong>{receiptKinds[kind]}</strong>
              <small>
                {kind === "cash"
                  ? "ร้านออกให้ลูกค้า"
                  : "ร้านได้รับจากผู้จำหน่ายสินค้า"}
              </small>
            </span>
            <Icon name="arrow" />
          </button>
        ))}
        {dialogReceipt && deleteError?.id === dialogReceipt.id && (
          <p role="alert" className={s.error}>{deleteError.message}</p>
        )}
        <div className={s.kindFooter}>
          {dialogReceipt && !dialogReceipt.kind && dialogReceipt.updatedAt && (
            <ConfirmDelete
              key={dialogReceipt.id + dialogReceipt.updatedAt}
              className={s.deleteReceipt}
              label="ลบบิล"
              confirmation="ยืนยันลบบิล"
              disabled={!!deleting}
              onConfirm={() => void deleteReceipt(dialogReceipt)}
            />
          )}
          <button
            type="button"
            onClick={() => chooser.current?.close()}
          >
            ยกเลิก
          </button>
        </div>
      </dialog>
      <section aria-label="รายการบิล">
        <div className={s.listHead}>
          <h2>
            รายการบิล <span>{inDay.size}</span>
          </h2>
          <small>
            <i data-off={syncError || loading} />
            {syncError
              ? "เชื่อมต่อขัดข้อง"
              : loading
                ? "กำลังเชื่อมต่อ"
                : "ซิงก์อัตโนมัติ"}
          </small>
        </div>
        {syncError && (
          <p className={s.error} role="alert">
            โหลดข้อมูลล่าสุดไม่สำเร็จ{" "}
            <button className={s.link} onClick={() => setRefresh((n) => n + 1)}>
              ลองอีกครั้ง
            </button>
          </p>
        )}
        {!inDay.size && (
          <div className={s.empty}>
            <span>
              <Icon name="paper" />
            </span>
            <h3>
              {loading
                ? "กำลังโหลดรายการ…"
                : syncError
                  ? "รอการเชื่อมต่อ"
                  : "ไม่มีบิลในวันที่เลือก"}
            </h3>
            {!loading && !syncError && (
              <p>แตะ “บิลร้าน32” หรือ “ใบวางบิล” เพื่อเพิ่มบิลใหม่</p>
            )}
          </div>
        )}
        {rows.map((r) => {
          const shown = inDay.has(r.id)
          const isEditing = editing.has(r.id)
          if (!shown && !isEditing) return null
          const expanded = shown && open === r.id
          const creating = creation[r.id]
          const kindChange = kindChanges[r.id]
          const visible = kindChange ? { ...r, kind: kindChange.kind } : r
          const draft = drafts[r.id]
          const customer = (draft?.customer ?? r.customer).trim()
          const receiver = (draft?.receiver ?? r.receiver).trim()
          const receiverLabel = receiver && receiver !== defaultReceiptReceiver ? "ผู้เซ็นรับ " + receiver : ""
          const text = r.text.trim()
          const note = r.notes.trim()
          const kindName = visible.kind ? receiptKinds[visible.kind] : "บิลยังไม่ระบุประเภท"
          const title = customer || kindName
          const description = note || text || receiverLabel || (customer ? kindName : "")
          const photoUrl = r.imageId && branchPhotoUrl(api + "/photo", r.id, r.imageId)
          const writeError = creating?.error || kindChange?.error
          return (
            <article className={s.card} key={r.id} data-open={expanded} hidden={!shown}>
              <div className={s.receiptRow}>
                {photoUrl && !(isEditing && expanded) && shown && (
                  <PhotoTrigger className={s.receiptThumb} src={photoUrl} label={"ภาพบิล " + title}>
                    <img src={photoUrl + "&size=thumb"} alt="" width={44} height={44} loading="lazy" decoding="async" />
                  </PhotoTrigger>
                )}
                <button
                  id={"summary-" + r.id}
                  type="button"
                  className={s.cardHead}
                  aria-expanded={expanded}
                  aria-controls={"receipt-" + r.id}
                  onClick={() => (visible.kind ? toggle(r.id) : chooseKind(visible))}
                >
                  <span className={s.cardName}>
                    <strong>{title}</strong>
                    {description && <small>{description}</small>}
                  </span>
                  {r.total && <span className={s.receiptTotal}>{totalFormat.format(Number(r.total))} บาท</span>}
                  {(writeError || creating || kindChange) && (
                    <span className={s.status} data-state={writeError ? "failed" : "syncing"}>
                      {writeError ? "รอซิงก์" : "กำลังซิงก์"}
                    </span>
                  )}
                </button>
                {r.updatedAt && !(isEditing && expanded) && (
                  <button
                    id={"edit-" + r.id}
                    type="button"
                    className={s.editReceipt}
                    aria-label={"แก้ไข " + title}
                    onClick={() => visible.kind ? openReceipt(r.id) : chooseKind(visible)}
                  >
                    แก้ไข
                  </button>
                )}
              </div>
              <div
                className={s.expand}
                id={"receipt-" + r.id}
                aria-hidden={!expanded}
                inert={!expanded}
              >
                <div>
                  {writeError && (
                    <p role="alert" className={s.writeError}>
                      {writeError}{" "}
                      <button
                        className={s.link}
                        onClick={() => {
                          if (creating?.error) void ensureCreated(r.id).catch(() => {})
                          else if (kindChange?.error) changeKind(r.id, kindChange.kind)
                        }}
                      >ลองซิงก์อีกครั้ง</button>
                      {!creating && kindChange?.error && (
                        <button
                          className={s.link}
                          onClick={() => {
                            markUnsaved("kind:" + r.id, false)
                            setKindChanges((prev) => withoutKey(prev, r.id))
                          }}
                        >ใช้ประเภทเดิม</button>
                      )}
                    </p>
                  )}
                  {isEditing ? (
                    <Editor
                      receipt={visible}
                      technicianNames={technicianNames}
                      changeKind={() => chooseKind(visible)}
                      update={update}
                      reportDraft={reportDraft}
                      reportPhotoPending={(id, pending) => markUnsaved("photo:" + id, pending)}
                      ensureCreated={ensureCreated}
                      followDate={followDate}
                      finish={(restoreKeyboardFocus) => finishReceipt(r.id, restoreKeyboardFocus)}
                    />
                  ) : expanded && (receiverLabel || text || note) && (
                    <div className={s.readReceipt}>
                      {receiverLabel && <p>{receiverLabel}</p>}
                      {text && <p><strong>ข้อความจากบิล</strong>{text}</p>}
                      {note && <p><strong>โน้ต</strong>{note}</p>}
                    </div>
                  )}
                  {expanded && r.updatedAt && (
                    <div className={s.receiptActions}>
                      {deleteError?.id === r.id && (
                        <p role="alert" className={s.error}>{deleteError.message}</p>
                      )}
                      <ConfirmDelete
                        key={r.updatedAt}
                        className={s.deleteReceipt}
                        label="ลบบิล"
                        confirmation="ยืนยันลบบิล"
                        disabled={!!deleting}
                        onConfirm={() => void deleteReceipt(r)}
                      />
                    </div>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </section>
    </Frame>
  )
}
export default function ReceiptDesk({ userName, userId }: { userName: string | null; userId: string | null }) {
  return userName && userId ? <Workspace userName={userName} userId={userId} /> : <Login />
}
