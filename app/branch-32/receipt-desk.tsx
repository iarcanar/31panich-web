"use client"

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import Image from "next/image"
import {
  receiptKinds,
  type ReceiptKind,
  type Receipt,
  type ReceiptFields,
} from "@/lib/branch-32-types"
import OpeningPanel from "./opening-panel"
import DeskNotes from "./desk-notes"
import MobileTray, { useDeskAppearance } from "./mobile-tray"
import type { DeskPane } from "./tray-icon"
import brandMark from "./brand-mark.webp"
import catDeskHero from "./cat-desk-hero.webp"
import s from "./receipt-desk.module.css"

const api = "/api/branch-32/receipts"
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
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || "เชื่อมต่อไม่สำเร็จ กรุณาลองอีกครั้ง")
  return data as T
}
function message(e: unknown) {
  return e instanceof Error ? e.message : "เกิดข้อผิดพลาด กรุณาลองอีกครั้ง"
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
      await request("/api/admin/auth", "POST", {
        username: data.get("username"),
        password: data.get("password"),
      })
      router.refresh()
    } catch (e) {
      setError(
        message(e) === "wrong credentials"
          ? "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"
          : "เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง",
      )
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
const statusText = {
  idle: "รอภาพบิล",
  reading: "กำลังอ่านภาพ",
  done: "อ่านภาพแล้ว",
  failed: "อ่านภาพไม่สำเร็จ",
}
function Photo({
  receipt,
  update,
}: {
  receipt: Receipt
  update: (r: Receipt) => void
}) {
  const camera = useRef<HTMLInputElement>(null),
    picker = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [drag, setDrag] = useState(false)
  const locking = useRef(false)
  async function read(imageId: string) {
    const endpoint = api + "/ocr"
    const payload = { id: receipt.id, imageId }
    const { receipt: next, lease } = await request<{
      receipt: Receipt
      lease?: string
    }>(endpoint, "POST", payload)
    update(next)
    if (!lease) return
    try {
      const { readReceiptPhoto } = await import("./desk-ocr")
      const text = await readReceiptPhoto(
        api + "/photo?" + new URLSearchParams(payload),
      )
      if (!text.trim()) throw Error("อ่านตัวอักษรไม่ชัด")
      const result = await request<{ receipt: Receipt }>(endpoint, "PATCH", {
        ...payload,
        lease,
        text,
      })
      update(result.receipt)
    } catch {
      try {
        const result = await request<{ receipt: Receipt }>(endpoint, "PATCH", {
          ...payload,
          lease,
          failed: true,
        })
        update(result.receipt)
      } catch {
        /* An expired lease can be retried from the receipt. */
      }
      throw Error("อ่านภาพไม่สำเร็จ ลองถ่ายใหม่หรือพิมพ์ข้อความจากบิลได้เลย")
    }
  }
  async function upload(file?: File) {
    if (!file || locking.current) return
    setError("")
    if (file.size > 15 * 1024 * 1024) {
      setError("กรุณาเลือกภาพขนาดไม่เกิน 15 MB")
      return
    }
    locking.current = true
    setBusy(true)
    try {
      const { uploadUrl, params } = await request<{
        uploadUrl: string
        params: Record<string, string>
      }>(api + "/photo", "POST", { id: receipt.id })
      const form = new FormData()
      Object.entries(params).forEach(([key, value]) =>
        form.append(key, String(value)),
      )
      form.append("file", file)
      const res = await fetch(uploadUrl, { method: "POST", body: form })
      if (!res.ok) throw Error("อัปโหลดภาพไม่สำเร็จ กรุณาเลือกไฟล์ภาพอีกครั้ง")
      const image = await res.json()
      const { receipt: next } = await request<{ receipt: Receipt }>(
        api + "/photo",
        "PATCH",
        {
          id: receipt.id,
          imageId: image.public_id,
          signature: image.signature,
          version: image.version,
        },
      )
      update(next)
      await read(next.imageId)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      locking.current = false
    }
  }
  async function retry() {
    if (locking.current) return
    locking.current = true
    setError("")
    setBusy(true)
    try {
      await read(receipt.imageId)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
      locking.current = false
    }
  }
  const url =
    api +
    "/photo?" +
    new URLSearchParams({ id: receipt.id, imageId: receipt.imageId })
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
          void upload(e.dataTransfer.files[0])
        }}
      >
        {receipt.imageId ? (
          <a href={url} target="_blank" rel="noreferrer">
            <img alt="เปิดภาพบิลขนาดเต็ม" src={url} />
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
          void upload(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      <input
        ref={picker}
        type="file"
        hidden
        accept="image/*,.heic,.heif,.tif,.tiff"
        onChange={(e) => {
          void upload(e.target.files?.[0])
          e.target.value = ""
        }}
      />
      {(busy || receipt.ocrStatus === "reading") && (
        <small role="status">กำลังประมวลผลภาพ…</small>
      )}
      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}
      {receipt.imageId &&
        !busy &&
        (error ||
          receipt.ocrStatus === "failed" ||
          receipt.ocrStatus === "idle" ||
          receipt.ocrStatus === "reading") && (
          <button className={s.link} onClick={retry}>
            อ่านภาพอีกครั้ง
          </button>
        )}
    </div>
  )
}
function Editor({
  receipt,
  update,
  dirty,
  changeKind,
}: {
  receipt: Receipt
  update: (r: Receipt) => void
  changeKind: () => void
  dirty: (id: string, value: boolean) => void
}) {
  const [draft, setDraft] = useState<Partial<ReceiptFields>>({})
  const pending = useRef<Partial<ReceiptFields>>({})
  const saving = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [state, setState] = useState(""),
    [error, setError] = useState("")
  useEffect(() => () => clearTimeout(timer.current), [])
  async function flush() {
    clearTimeout(timer.current)
    if (saving.current || !Object.keys(pending.current).length) return
    saving.current = true
    setState("กำลังบันทึก…")
    setError("")
    const sent = { ...pending.current }
    try {
      const { receipt: next } = await request<{ receipt: Receipt }>(
        api,
        "PATCH",
        { id: receipt.id, fields: sent },
      )
      update(next)
      for (const key of Object.keys(sent) as (keyof ReceiptFields)[]) {
        if (pending.current[key] === sent[key]) delete pending.current[key]
      }
      setDraft({ ...pending.current })
      if (!Object.keys(pending.current).length) {
        dirty(receipt.id, false)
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
    setDraft({ ...pending.current })
    dirty(receipt.id, true)
    setState("รอบันทึก")
    setError("")
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 650)
  }
  const fields = { ...receipt, ...draft }
  const partyLabel =
    receipt.kind === "supplier" ? "ชื่อซัพพลายเออร์" : "ชื่อลูกค้า"
  return (
    <div className={s.editor}>
      <Photo receipt={receipt} update={update} />
      <div className={s.fields}>
        <button className={s.kindEdit} type="button" onClick={changeKind}>
          เปลี่ยนประเภทบิล
        </button>
        <label>
          {partyLabel}
          <input
            maxLength={180}
            value={fields.customer}
            placeholder={"ระบุ" + partyLabel}
            onChange={(e) => edit("customer", e.target.value)}
            onBlur={flush}
          />
        </label>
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
            placeholder="ข้อความจะปรากฏเมื่ออ่านภาพเสร็จ หรือพิมพ์ที่นี่ได้เลย"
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
function Workspace({ userName }: { userName: string }) {
  const router = useRouter()
  const [rows, setRows] = useState<Receipt[]>([]),
    [open, setOpen] = useState(""),
    [visited, setVisited] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [syncError, setSyncError] = useState(false),
    [creating, setCreating] = useState(false)
  const [signingOut, setSigningOut] = useState(false),
    [refresh, setRefresh] = useState(0)
  const chooser = useRef<HTMLDialogElement>(null)
  const [kindTarget, setKindTarget] = useState<Receipt | null>(null)
  const [kindError, setKindError] = useState("")
  const createId = useRef<Partial<Record<ReceiptKind, string>>>({}),
    creatingRef = useRef(false),
    unsaved = useRef(new Set<string>())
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
            updatedAt: string
          }
          if (active) {
            setRows((prev) => merge(prev, data.receipts))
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
    setRows((prev) => merge(prev, [r]))
  }
  function toggle(id: string) {
    setVisited((prev) => new Set(prev).add(id))
    setOpen((prev) => (prev === id ? "" : id))
  }
  function chooseKind(receipt: Receipt) {
    setKindTarget(receipt)
    setKindError("")
    chooser.current?.showModal()
  }
  async function add(kind: ReceiptKind, target: Receipt | null = null) {
    if (creatingRef.current) return
    creatingRef.current = true
    setCreating(true)
    setError("")
    try {
      const result = target
        ? await request<{ receipt: Receipt }>(api, "PATCH", {
            id: target.id,
            kind,
          })
        : await request<{ receipt: Receipt }>(api, "POST", {
            id: (createId.current[kind] ||= crypto.randomUUID()),
            kind,
          })
      const receipt = result.receipt
      if (!target) delete createId.current[kind]
      chooser.current?.close()
      update(receipt)
      setVisited((prev) => new Set(prev).add(receipt.id))
      setOpen(receipt.id)
      requestAnimationFrame(() =>
        document.getElementById("summary-" + receipt.id)?.focus(),
      )
    } catch (e) {
      if (target) setKindError(message(e))
      else setError(message(e))
    } finally {
      creatingRef.current = false
      setCreating(false)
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
      await request("/api/admin/auth", "POST", { action: "logout" })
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
          <p>ถ่ายภาพบิล อ่านข้อความ และจัดเก็บบิลของร้าน</p>
          <div className={s.createActions} aria-label="สร้างบิลใหม่" aria-busy={creating}>
            <button className={s.primary} onClick={() => add("cash")} disabled={creating}><Icon name="plus"/>บิลร้าน32</button>
            <button className={s.secondaryCreate} onClick={() => add("supplier")} disabled={creating}><Icon name="plus"/>ใบวางบิล</button>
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
        onCancel={(e) => {
          if (creatingRef.current) e.preventDefault()
        }}
      >
        <h2 id="kind-title">เลือกประเภทบิล</h2>
        {(["cash", "supplier"] as const).map((kind) => (
          <button
            key={kind}
            className={s.kindOption}
            type="button"
            disabled={creating}
            onClick={() => { if (kindTarget) void add(kind, kindTarget) }}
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
        {kindError && (
          <p role="alert" className={s.error}>
            {kindError}
          </p>
        )}
        <div className={s.kindFooter}>
          <small role="status">{creating ? "กำลังบันทึก…" : ""}</small>
          <button
            type="button"
            disabled={creating}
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
          return (
            <article className={s.card} key={r.id} data-open={expanded}>
              <button
                id={"summary-" + r.id}
                className={s.cardHead}
                aria-expanded={expanded}
                aria-controls={"receipt-" + r.id}
                onClick={() => (r.kind ? toggle(r.id) : chooseKind(r))}
              >
                <span className={s.cardIcon}>
                  <Icon name="paper" />
                </span>
                <span className={s.cardName}>
                  <strong>
                    {r.customer ||
                      (r.kind ? receiptKinds[r.kind] : "บิลยังไม่ระบุประเภท")}
                  </strong>
                  {r.customer && (
                    <small className={s.kindLabel}>
                      {r.kind ? receiptKinds[r.kind] : "ยังไม่ระบุประเภท"}
                    </small>
                  )}
                  <small>
                    {r.date
                      ? new Date(r.date + "T12:00:00").toLocaleDateString(
                          "th-TH",
                          { day: "numeric", month: "short", year: "numeric" },
                        )
                      : "ยังไม่ระบุวันที่"}{" "}
                    · ผู้เซ็นรับ {r.receiver || "—"}
                  </small>
                </span>
                <span className={s.status} data-state={r.ocrStatus}>
                  {statusText[r.ocrStatus]}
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
                  {visited.has(r.id) && (
                    <Editor
                      receipt={r}
                      changeKind={() => chooseKind(r)}
                      update={update}
                      dirty={(id, value) => {
                        if (value) unsaved.current.add(id)
                        else unsaved.current.delete(id)
                      }}
                    />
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
