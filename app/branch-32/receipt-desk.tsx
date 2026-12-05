"use client"

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import {
  defaultReceiptReceiver,
  receiptDay,
  receiptKinds,
  type ReceiptKind,
  type Receipt,
  type ReceiptFields,
} from "@/lib/branch-32-types"
import OpeningPanel from "./opening-panel"
import DeskNotes from "./desk-notes"
import ConfirmDelete from "./confirm-delete"
import {
  branchPhotoTypes, branchPhotoUrl, maxBranchPhotoSize, uploadBranchPhoto, type SignedBranchPhoto,
} from "./desk-photo"
import MobileTray, { useDeskAppearance } from "./mobile-tray"
import type { DeskPane } from "./tray-icon"
import brandMark from "./brand-mark.webp"
import catDeskHero from "./cat-desk-hero.webp"
import s from "./receipt-desk.module.css"

const api = "/api/branch-32/receipts"
const authApi = "/api/branch-32/auth"
const accountApi = "/api/branch-32/account"
const paths = {
  plus: "M12 5v14M5 12h14",
  camera:
    "M3 7h4l2-3h6l2 3h4v13H3z M15.5 13a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0",
  paper:
    "M5 3l2 1.5L9 3l3 1.5L15 3l2 1.5L19 3v18l-2-1.5-2 1.5-3-1.5L9 21l-2-1.5L5 21z M8.5 9h7m-7 4h5",
  upload: "M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6",
  down: "m6 9 6 6 6-6",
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
  opening,
}: {
  children: ReactNode
  account?: ReactNode
  opening?: ReactNode
}) {
  const [pane, setPane] = useState<DeskPane>("receipts")
  const appearance = useDeskAppearance()
  return (
    <main
      className={s.shell}
      data-branch-theme={appearance.theme}
      data-branch-font={appearance.font}
      data-workspace={!!opening}
    >
      <div className={opening ? s.deskWrap : s.wrap}>
        <header className={s.bar}>
          <div className={s.brand}>
            <Image src={brandMark} alt="" width={34} height={34} unoptimized className={s.mark} />
            32พานิช
          </div>
          {account}
        </header>
        {opening ? (
          <div className={s.deskLayout}>
            <div id="desk-pane-opening" className={s.pane} data-current={pane === "opening"}>
              {opening}
            </div>
            <div id="desk-pane-receipts" className={s.receiptColumn} data-current={pane === "receipts"}>
              {children}
            </div>
            <div id="desk-pane-notes" className={s.pane} data-current={pane === "notes"}>
              <DeskNotes />
            </div>
          </div>
        ) : children}
        {opening && <MobileTray pane={pane} onPane={setPane} appearance={appearance} />}
      </div>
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
          <button type="button" className={s.accountClose} aria-label="ปิดตั้งค่าบัญชี" disabled={busy} onClick={() => dialog.current?.close()}>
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
                <input className={s.accountCode} name="code" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} required autoFocus />
              </label>
            ) : (
              <>
                <label>
                  ชื่อผู้ใช้
                  <input name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} defaultValue={username} maxLength={80} required autoFocus />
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
    if (file.size > maxBranchPhotoSize) {
      setError("กรุณาเลือกภาพขนาดไม่เกิน 15 MB")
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
          <a href={preview?.url || url} target="_blank" rel="noreferrer">
            {receipt.imageId && (
              <img
                ref={confirmedImage}
                alt={preview ? "" : "เปิดภาพบิลขนาดเต็ม"}
                src={url}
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
          </a>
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

function Editor({
  receipt,
  technicianNames,
  update,
  reportDraft,
  reportPhotoPending,
  ensureCreated,
  changeKind,
}: {
  receipt: Receipt
  technicianNames: string[]
  update: (r: Receipt) => void
  changeKind: () => void
  reportDraft: (id: string, draft: Partial<ReceiptFields>) => void
  reportPhotoPending: (id: string, pending: boolean) => void
  ensureCreated: (id: string) => Promise<void>
}) {
  const [draft, setDraft] = useState<Partial<ReceiptFields>>({})
  const [suggestNames, setSuggestNames] = useState(false)
  const pending = useRef<Partial<ReceiptFields>>({})
  const saving = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [state, setState] = useState(""),
    [error, setError] = useState("")
  useEffect(() => () => clearTimeout(timer.current), [])
  function publishDraft() {
    const snapshot = { ...pending.current }
    setDraft(snapshot)
    reportDraft(receipt.id, snapshot)
  }
  async function flush() {
    clearTimeout(timer.current)
    if (saving.current || !Object.keys(pending.current).length) return
    saving.current = true
    setState("กำลังบันทึก…")
    setError("")
    const sent = { ...pending.current }
    try {
      await ensureCreated(receipt.id)
      const { receipt: next } = await request<{ receipt: Receipt }>(
        api,
        "PATCH",
        { id: receipt.id, fields: sent },
      )
      update(next)
      for (const key of Object.keys(sent) as (keyof ReceiptFields)[]) {
        if (pending.current[key] === sent[key]) delete pending.current[key]
      }
      publishDraft()
      if (!Object.keys(pending.current).length) {
        setState("บันทึกแล้ว")
      }
      saving.current = false
      if (Object.keys(pending.current).length) void flush()
    } catch (e) {
      saving.current = false
      setError(message(e))
      setState("ยังไม่ได้บันทึก")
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
          <button onClick={flush} disabled={!Object.keys(draft).length}>
            <Icon name="check" />
            บันทึก
          </button>
        </div>
        {error && (
          <p role="alert" className={s.error}>
            {error} · กดบันทึกเพื่อลองอีกครั้ง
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

type PendingWrite = { error?: string }
type PendingKind = PendingWrite & { kind: ReceiptKind }

function withoutKey<T>(record: Record<string, T>, key: string) {
  if (!(key in record)) return record
  const copy = { ...record }
  delete copy[key]
  return copy
}

function Workspace({ userName }: { userName: string }) {
  const router = useRouter()
  const [rows, setRows] = useState<Receipt[]>([]),
    [open, setOpen] = useState(""),
    [visited, setVisited] = useState<Set<string>>(new Set())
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
  const [drafts, setDrafts] = useState<Record<string, Partial<ReceiptFields>>>({})
  const [signingOut, setSigningOut] = useState(false),
    [refresh, setRefresh] = useState(0)
  const chooser = useRef<HTMLDialogElement>(null)
  const [kindTarget, setKindTarget] = useState<Receipt | null>(null)
  const dialogReceipt = kindTarget && rows.find((row) => row.id === kindTarget.id)
  const [deleting, setDeleting] = useState("")
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null)
  const deleted = useRef(new Set<string>())
  const unconfirmed = useRef(new Map<string, ReceiptKind>())
  const createJobs = useRef(new Map<string, Promise<void>>())
  const kindJobs = useRef(new Map<string, Promise<void>>())
  const unsaved = useRef(new Set<string>())
  useEffect(() => {
    let active = true,
      running = false,
      queued = false,
      since = "",
      source: EventSource | null = null
    async function load() {
      if (!active || document.hidden) return
      if (running) {
        queued = true
        return
      }
      running = true
      try {
        const res = await fetch(
          api + (since ? "?since=" + encodeURIComponent(since) : ""),
          { cache: "no-store" },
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
            since = data.updatedAt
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
        source?.close()
        source = null
        return
      }
      if (!source && typeof EventSource !== "undefined") {
        source = new EventSource("/api/branch-32/events")
        const refreshOpening = () => window.dispatchEvent(new Event("branch-32:opening"))
        const refreshNotes = () => window.dispatchEvent(new Event("branch-32:notes"))
        source.onopen = () => {
          void load()
          refreshOpening()
          refreshNotes()
        }
        source.addEventListener("change", load)
        source.addEventListener("opening", refreshOpening)
        source.addEventListener("notes", refreshNotes)
      }
      void load()
    }
    visible()
    const interval = setInterval(() => {
      if (source?.readyState !== 1) {
        void load()
        if (!document.hidden) window.dispatchEvent(new Event("branch-32:notes"))
      }
    }, 9000)
    window.addEventListener("focus", load)
    document.addEventListener("visibilitychange", visible)
    function unload(e: BeforeUnloadEvent) {
      if (unsaved.current.size) {
        e.preventDefault()
        e.returnValue = ""
      }
    }
    window.addEventListener("beforeunload", unload)
    return () => {
      active = false
      source?.close()
      clearInterval(interval)
      window.removeEventListener("focus", load)
      document.removeEventListener("visibilitychange", visible)
      window.removeEventListener("beforeunload", unload)
    }
  }, [refresh])
  function update(r: Receipt) {
    setRows((prev) => deleted.current.has(r.id) ? prev : merge(prev, [r]))
  }
  function recordDeletions(ids: string[]) {
    const received = ids.filter((id) => !deleted.current.has(id))
    if (!received.length) return
    for (const id of received) {
      deleted.current.add(id)
      unconfirmed.current.delete(id)
      for (const prefix of ["create:", "kind:", "fields:", "photo:"]) markUnsaved(prefix + id, false)
    }
    setOpen((previous) => deleted.current.has(previous) ? "" : previous)
    setVisited((previous) => new Set([...previous].filter((id) => !deleted.current.has(id))))
    setDrafts((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !deleted.current.has(id))))
  }
  async function deleteReceipt(receipt: Receipt) {
    if (deleting) return
    const id = receipt.id
    if (["create:", "kind:", "fields:", "photo:"].some((prefix) => unsaved.current.has(prefix + id))) {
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
  function toggle(id: string) {
    setVisited((prev) => new Set(prev).add(id))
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
    setDrafts((prev) => hasFields ? { ...prev, [id]: fields } : withoutKey(prev, id))
  }
  function openReceipt(id: string) {
    setVisited((prev) => new Set(prev).add(id))
    setOpen(id)
    requestAnimationFrame(() => document.getElementById("summary-" + id)?.focus())
  }
  function ensureCreated(id: string): Promise<void> {
    const kind = unconfirmed.current.get(id)
    if (!kind) return Promise.resolve()
    const active = createJobs.current.get(id)
    if (active) return active
    setCreation((prev) => ({ ...prev, [id]: {} }))
    const job = request<{ receipt: Receipt }>(api, "POST", { id, kind })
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
    unconfirmed.current.set(id, kind)
    markUnsaved("create:" + id, true)
    setError("")
    const now = new Date()
    update({
      id, kind, date: receiptDay(now), customer: "", receiver: defaultReceiptReceiver, text: "",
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
      opening={<OpeningPanel />}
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
      <section className={s.hero}>
        <div>
          <h1>
            โต๊ะรับบิล<span>.</span>
          </h1>
          <p>แนบภาพและจัดเก็บบิลของร้าน</p>
          <div className={s.createActions} aria-label="สร้างบิลใหม่">
            <button className={s.primary} onClick={() => add("cash")}><Icon name="plus"/>บิลร้าน32</button>
            <button className={s.secondaryCreate} onClick={() => add("supplier")}><Icon name="plus"/>ใบวางบิล</button>
          </div>
        </div>
        <Image src={catDeskHero} alt="" loading="eager" unoptimized className={s.heroArt} />
      </section>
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
            รายการบิล <span>{rows.length}</span>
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
        {!rows.length && (
          <div className={s.empty}>
            <span>
              <Icon name="paper" />
            </span>
            <h3>
              {loading
                ? "กำลังโหลดรายการ…"
                : syncError
                  ? "รอการเชื่อมต่อ"
                  : "ยังไม่มีบิลในสาขานี้"}
            </h3>
            {!loading && !syncError && (
              <p>เลือก “บิลร้าน32” หรือ “ใบวางบิล” เพื่อเริ่มบันทึกบิลใบแรก</p>
            )}
          </div>
        )}
        {rows.map((r) => {
          const expanded = open === r.id
          const creating = creation[r.id]
          const kindChange = kindChanges[r.id]
          const visible = kindChange ? { ...r, kind: kindChange.kind } : r
          const summary = { ...visible, ...drafts[r.id] }
          const writeError = creating?.error || kindChange?.error
          return (
            <article className={s.card} key={r.id} data-open={expanded}>
              <button
                id={"summary-" + r.id}
                className={s.cardHead}
                aria-expanded={expanded}
                aria-controls={"receipt-" + r.id}
                onClick={() => (visible.kind ? toggle(r.id) : chooseKind(visible))}
              >
                <span className={s.cardIcon}>
                  <Icon name="paper" />
                </span>
                <span className={s.cardName}>
                  <strong>
                    {summary.customer ||
                      (summary.kind ? receiptKinds[summary.kind] : "บิลยังไม่ระบุประเภท")}
                  </strong>
                  {summary.customer && (
                    <small className={s.kindLabel}>
                      {summary.kind ? receiptKinds[summary.kind] : "ยังไม่ระบุประเภท"}
                    </small>
                  )}
                  <small>
                    {summary.date
                      ? new Date(summary.date + "T12:00:00").toLocaleDateString(
                          "th-TH",
                          { day: "numeric", month: "short", year: "numeric" },
                        )
                      : "ยังไม่ระบุวันที่"}{" "}
                    · ผู้เซ็นรับ {summary.receiver || "—"}
                  </small>
                </span>
                <span className={s.status} data-state={writeError ? "failed" : creating || kindChange ? "syncing" : r.imageId ? "attached" : "idle"}>
                  {writeError ? "รอซิงก์" : creating || kindChange ? "กำลังซิงก์" : r.imageId ? "แนบภาพแล้ว" : "รอภาพบิล"}
                </span>
                <span className={s.chev}>
                  <Icon name="down" />
                </span>
              </button>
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
                  {visited.has(r.id) && (
                    <Editor
                      receipt={visible}
                      technicianNames={technicianNames}
                      changeKind={() => chooseKind(visible)}
                      update={update}
                      reportDraft={reportDraft}
                      reportPhotoPending={(id, pending) => markUnsaved("photo:" + id, pending)}
                      ensureCreated={ensureCreated}
                    />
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
export default function ReceiptDesk({ userName }: { userName: string | null }) {
  return userName ? <Workspace userName={userName} /> : <Login />
}
