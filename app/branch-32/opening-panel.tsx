"use client"

import {
  useCallback, useEffect, useRef, useState,
  type FormEvent, type FocusEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent,
} from "react"
import type { OpeningColor, OpeningState } from "@/lib/branch-32-opening-types"
import s from "./opening-panel.module.css"

const endpoint = "/api/branch-32/opening"
const colors = { yellow: "เหลือง", green: "เขียว", blue: "ฟ้า", rose: "ชมพู" } satisfies Record<OpeningColor, string>
const dayFormat = new Intl.DateTimeFormat("th-TH", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "Asia/Bangkok",
})

type Item = OpeningState["items"][number]
type Note = OpeningState["notes"][number]
type NoteDetail = { username: string; secret: string }
type Control = { action: "check"; id: string; done: boolean; day: string }
  | { action: "saveItem"; id: string; label: string }
  | { action: "removeItem"; id: string }
  | { action: "reorderItems"; ids: string[] }
  | ({ action: "saveNote" } & Note & NoteDetail)
  | { action: "removeNote"; id: string }

function preview(state: OpeningState, control: Control): OpeningState {
  switch (control.action) {
    case "check":
      return control.day !== state.day ? state : {...state, items:state.items.map(row=>row.id===control.id?{...row,done:control.done}:row)}
    case "saveItem": {
      const exists=state.items.some(row=>row.id===control.id)
      return {...state,items:exists?state.items.map(row=>row.id===control.id?{...row,label:control.label}:row):[...state.items,{id:control.id,label:control.label,done:false}]}
    }
    case "removeItem": return {...state,items:state.items.filter(row=>row.id!==control.id)}
    case "reorderItems": {
      const positions=new Map(control.ids.map((id,index)=>[id,index]))
      return {...state,items:[...state.items].sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity))}
    }
    case "saveNote": {
      const meta={id:control.id,title:control.title,color:control.color}
      return {...state,notes:state.notes.some(row=>row.id===control.id)?state.notes.map(row=>row.id===control.id?meta:row):[...state.notes,meta]}
    }
    case "removeNote": return {...state,notes:state.notes.filter(row=>row.id!==control.id)}
  }
}

async function request<T>(method: "GET" | "PATCH" | "POST", body?: Control | { id: string }, signal?: AbortSignal) {
  const response = await fetch(endpoint, {
    method,
    cache: "no-store",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  })
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) {
    throw Error(typeof result?.error === "string" ? result.error : "เชื่อมต่อแผงเปิดร้านไม่สำเร็จ")
  }
  return result as T
}

const iconPaths = {
  plus: "M12 5v14M5 12h14",
  edit: "m5 16-1 4 4-1L20 7l-3-3zM14 7l3 3",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  lock: "M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3",
  notice: "M12 8v4m0 4h.01M10.3 4.7l-7 12a2 2 0 0 0 1.7 3h14a2 2 0 0 0 1.7-3l-7-12a2 2 0 0 0-3.4 0z",
  check: "m5 12 4 4L19 6",
  down: "m6 9 6 6 6-6",
  sun: "M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19m0-14-1.5 1.5m-11 11L5 19m12-7a5 5 0 1 1-10 0 5 5 0 0 1 10 0z",
}
function Icon({ name }: { name: keyof typeof iconPaths }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={iconPaths[name]} />
    </svg>
  )
}

type Mutate = (control: Control) => Promise<boolean>
type TaskDrag = { id: string; pointerId: number; y: number; frame: number }

function ItemEditor({ item, mutate, close, locked }: { item: Pick<Item, "id" | "label">; mutate: Mutate; close: () => void; locked: boolean }) {
  const [confirmRemove, setConfirmRemove] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const label = String(form.get("label") || "").trim()
    if (label) { void mutate({ action: "saveItem", id: item.id, label }); close() }
  }
  return (
    <form className={s.form} onSubmit={save}>
      <label>
        ชื่อรายการ
        <input name="label" maxLength={120} defaultValue={item.label} required />
      </label>
      <div className={s.actions}>
        <button type="submit" className={s.accent} disabled={locked}>บันทึก</button>
        <button type="button" onClick={close} disabled={locked}>ยกเลิก</button>
        {item.label && (
          <button
            type="button" className={s.remove} disabled={locked}
            onClick={async () => {
              if (!confirmRemove) setConfirmRemove(true)
              else {void mutate({ action: "removeItem", id: item.id }); close()}
            }}
          >{confirmRemove ? "ยืนยันลบ" : "ลบ"}</button>
        )}
      </div>
    </form>
  )
}

function NoteEditor({ note, mutate, close, locked }: { note: Note & NoteDetail; mutate: Mutate; close: () => void; locked: boolean }) {
  const [confirmRemove, setConfirmRemove] = useState(false)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const title = String(form.get("title") || "").trim()
    if (title && await mutate({
      action: "saveNote", id: note.id, title,
      color: form.get("color") as OpeningColor,
      username: String(form.get("account") || "").trim(),
      secret: String(form.get("detail") || ""),
    })) close()
  }
  return (
    <form className={s.form} onSubmit={save} autoComplete="off">
      <label>
        ชื่อแถบ
        <input name="title" defaultValue={note.title} maxLength={90} placeholder="เช่น เครื่องคิดเงิน" required />
      </label>
      <label>
        สีแถบ
        <select name="color" defaultValue={note.color}>
          {Object.entries(colors).map(([color, label]) => <option key={color} value={color}>{label}</option>)}
        </select>
      </label>
      <label>
        ชื่อผู้ใช้
        <input name="account" autoComplete="off" defaultValue={note.username} maxLength={180} placeholder="ชื่อผู้ใช้ของจุดนี้" spellCheck={false} autoCapitalize="off" />
      </label>
      <label>
        รหัสผ่านหรือข้อมูลสำคัญ
        <textarea name="detail" autoComplete="off" defaultValue={note.secret} rows={3} maxLength={4000} spellCheck={false} autoCapitalize="off" />
      </label>
      <div className={s.actions}>
        <button type="submit" className={s.accent} disabled={locked}>บันทึก</button>
        <button type="button" onClick={close} disabled={locked}>ยกเลิก</button>
        {note.title && (
          <button
            type="button" className={s.remove} disabled={locked}
            onClick={async () => {
              if (!confirmRemove) setConfirmRemove(true)
              else if (await mutate({ action: "removeNote", id: note.id })) close()
            }}
          >{confirmRemove ? "ยืนยันลบ" : "ลบ"}</button>
        )}
      </div>
    </form>
  )
}

export default function OpeningPanel({ active }: { active: boolean }) {
  const [data, setData] = useState<OpeningState | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [item, setItem] = useState<Pick<Item, "id" | "label"> | null>(null)
  const [note, setNote] = useState<(Note & NoteDetail) | null>(null)
  const [revealed, setRevealed] = useState<{ id: string; loading: boolean; detail?: NoteDetail } | null>(null)
  const confirmed = useRef<OpeningState | null>(null)
  const queue = useRef<{control:Control; finish:(ok:boolean)=>void}[]>([])
  const retryControl = useRef<Exclude<Control,{action:"saveNote"}>|null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; before?: string | null } | null>(null)
  const updating = useRef(false)
  const reloadQueued = useRef(false)
  const noteArea = useRef<HTMLElement>(null)
  const loaded = useRef<AbortController | null>(null)
  const revealing = useRef<AbortController | null>(null)
  const taskList = useRef<HTMLUListElement>(null)
  const taskDrag = useRef<TaskDrag | null>(null)

  const hideNotes = useCallback(() => {
    revealing.current?.abort()
    revealing.current = null
    setRevealed(null)
    setNote(null)
  }, [])

  const load = useCallback(async () => {
    if (document.hidden) return
    if (updating.current) {
      reloadQueued.current = true
      return
    }
    loaded.current?.abort()
    const controller = new AbortController()
    loaded.current = controller
    try {
      const state = await request<OpeningState>("GET", undefined, controller.signal)
      if (controller.signal.aborted) return
      confirmed.current = state
      setData(state)
    } catch (issue) {
      if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : "โหลดแผงเปิดร้านไม่สำเร็จ")
    }
  }, [])

  useEffect(() => {
    if (!active) {
      hideNotes()
      return
    }
    let pending: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      if (document.hidden || pending) return
      pending = setTimeout(() => {
        pending = undefined
        void load()
      }, 100)
    }
    const visibility = () => {
      if (document.hidden) hideNotes()
      else refresh()
    }
    const outsideNotes = (event: PointerEvent) => {
      if (event.target instanceof Node && !noteArea.current?.contains(event.target)) hideNotes()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hideNotes()
    }
    refresh()
    const timer = setInterval(refresh, 45000)
    window.addEventListener("focus", refresh)
    window.addEventListener("blur", hideNotes)
    window.addEventListener("branch-32:opening", refresh)
    document.addEventListener("visibilitychange", visibility)
    document.addEventListener("pointerdown", outsideNotes)
    document.addEventListener("keydown", escape)
    return () => {
      clearInterval(timer)
      clearTimeout(pending)
      if (taskDrag.current?.frame) cancelAnimationFrame(taskDrag.current.frame)
      loaded.current?.abort()
      revealing.current?.abort()
      window.removeEventListener("focus", refresh)
      window.removeEventListener("blur", hideNotes)
      window.removeEventListener("branch-32:opening", refresh)
      document.removeEventListener("visibilitychange", visibility)
      document.removeEventListener("pointerdown", outsideNotes)
      document.removeEventListener("keydown", escape)
    }
  }, [active, hideNotes, load])

  useEffect(() => {
    if (!data || !active) return
    const transition = Date.parse(data.open ? data.resetAt : data.opensAt)
    const delay = transition - Date.now()
    if (!Number.isFinite(delay)) return
    const timer = setTimeout(load, Math.max(1000, delay + 100))
    return () => clearTimeout(timer)
  }, [active, data, load])

  function publish() {
    if (confirmed.current) setData(queue.current.reduce((state,entry)=>preview(state,entry.control),confirmed.current))
  }

  async function drain() {
    if (updating.current) return
    updating.current = true
    setBusy(true)
    while (queue.current.length) {
      const entry=queue.current[0]
      let ok=false
      try {
        confirmed.current=await request<OpeningState>("PATCH",entry.control)
        ok=true
      } catch(issue) {
        reloadQueued.current=true
        const newer=queue.current.slice(1).some(({control})=>
          control.action===entry.control.action && ("id" in control && "id" in entry.control ? control.id===entry.control.id : true))
        if(!newer) {
          retryControl.current=entry.control.action==="saveNote"?null:entry.control
          setError(issue instanceof Error?issue.message:"บันทึกไม่สำเร็จ")
        }
      }
      queue.current.shift()
      publish()
      entry.finish(ok)
    }
    updating.current=false
    setBusy(false)
    if(reloadQueued.current){reloadQueued.current=false;void load()}
  }

  function mutate(control: Control): Promise<boolean> {
    loaded.current?.abort()
    retryControl.current=null
    setError("")
    return new Promise(resolve=>{
      const last = queue.current.at(-1)
      if (queue.current.length > 1 && control.action === "check" && last?.control.action === "check"
        && control.day === last.control.day && control.id === last.control.id) {
        queue.current.pop()
        last.finish(true)
      }
      queue.current.push({control,finish:resolve})
      publish()
      void drain()
    })
  }

  async function saveTaskOrder(ids: string[], focusId?: string) {
    await mutate({ action: "reorderItems", ids })
    if (focusId && document.activeElement === document.body) {
      document.getElementById("opening-grip-" + focusId)?.focus({ preventScroll: true })
    }
  }

  function dropBefore(id: string, y: number) {
    const rows = taskList.current?.querySelectorAll<HTMLLIElement>("[data-opening-task]")
    for (const row of rows ?? []) {
      if (row.dataset.openingTask === id) continue
      const bounds = row.getBoundingClientRect()
      if (y < bounds.top + bounds.height / 2) return row.dataset.openingTask ?? null
    }
    return null
  }

  function updateDrag() {
    const active = taskDrag.current
    if (!active) return
    active.frame = 0
    const before = dropBefore(active.id, active.y)
    setDropHint(prior => prior?.id === active.id && prior.before === before ? prior : { id: active.id, before })
    const edge = 56
    const scroll = active.y < edge ? -12 : active.y > window.innerHeight - edge ? 12 : 0
    if (scroll) {
      const previousY = window.scrollY
      window.scrollBy({ top: scroll, behavior: "instant" })
      if (window.scrollY !== previousY) active.frame = requestAnimationFrame(updateDrag)
    }
  }

  function startTaskDrag(event: ReactPointerEvent<HTMLButtonElement>, id: string) {
    if (event.button !== 0 || taskDrag.current) return
    event.currentTarget.setPointerCapture(event.pointerId)
    taskDrag.current = { id, pointerId: event.pointerId, y: event.clientY, frame: 0 }
    setDropHint({ id })
  }

  function moveTaskDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    const active = taskDrag.current
    if (!active || active.pointerId !== event.pointerId) return
    active.y = event.clientY
    if (!active.frame) active.frame = requestAnimationFrame(updateDrag)
  }

  function finishTaskDrag(event: ReactPointerEvent<HTMLButtonElement>, commit: boolean) {
    const active = taskDrag.current
    if (!active || active.pointerId !== event.pointerId) return
    taskDrag.current = null
    if (active.frame) cancelAnimationFrame(active.frame)
    setDropHint(null)
    if (!commit || !data) return
    const original = data.items.map(entry => entry.id)
    if (!original.includes(active.id)) return
    const ids = original.filter(id => id !== active.id)
    const before = dropBefore(active.id, event.clientY)
    const destination = before ? ids.indexOf(before) : ids.length
    if (destination < 0 || destination === original.indexOf(active.id)) return
    ids.splice(destination, 0, active.id)
    void saveTaskOrder(ids)
  }

  function moveTaskByKey(event: ReactKeyboardEvent<HTMLButtonElement>, id: string) {
    const offset = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0
    if (!offset || !data || taskDrag.current) return
    event.preventDefault()
    const ids = data.items.map(entry => entry.id)
    const position = ids.indexOf(id)
    const destination = position + offset
    if (position < 0 || destination < 0 || destination >= ids.length) return
    ids.splice(position, 1)
    ids.splice(destination, 0, id)
    void saveTaskOrder(ids, id)
  }

  async function showNote(id: string) {
    if(queue.current.some(({control})=>control.action==="saveNote")) return
    const alreadyOpen = revealed?.id === id
    hideNotes()
    if (alreadyOpen) return
    setError("")
    const controller = new AbortController()
    revealing.current = controller
    setRevealed({ id, loading: true })
    try {
      const detail = await request<NoteDetail>("POST", { id }, controller.signal)
      if (!controller.signal.aborted) setRevealed({ id, loading: false, detail })
    } catch (issue) {
      if (!controller.signal.aborted) {
        setRevealed(null)
        setError(issue instanceof Error ? issue.message : "เปิดโน้ตไม่สำเร็จ")
      }
    }
  }

  function leaveNote(event: FocusEvent<HTMLDivElement>) {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) hideNotes()
  }

  const total = data?.items.length ?? 0
  const done = data?.items.filter((entry) => entry.done).length ?? 0
  const items = data?.items ?? []
  const dropLast = dropHint?.before === null && items.findLast(entry => entry.id !== dropHint.id)?.id

  return (
    <aside className={s.panel} aria-label="แผงเปิดร้าน">
      <section className={s.card} aria-labelledby="branch-opening-checklist">
        <header className={s.header}>
          <span className={s.mark}><Icon name="sun" /></span>
          <div>
            <h2 id="branch-opening-checklist">เช็กลิสต์เปิดร้าน</h2>
            <small>{data?.day ? dayFormat.format(new Date(data.day + "T12:00:00+07:00")) + " · 08:00 น." : "เปิดร้าน 08:00 น."}</small>
          </div>
          <button
            className={s.iconButton} type="button" aria-label="เพิ่มรายการเปิดร้าน" disabled={!data}
            onClick={() => setItem({ id: crypto.randomUUID(), label: "" })}
          ><Icon name="plus" /></button>
        </header>

        {data ? (
          <>
            <div className={s.progress}>
              <progress value={done} max={total || 1} aria-label="ความคืบหน้าเช็กลิสต์เปิดร้าน" />
              <span>{done}/{total}</span>{busy && <small className={s.pending} role="status">กำลังบันทึก</small>}
            </div>
            {!data.open && <p className={s.help}>เริ่มเช็กได้เวลา 08:00 น.</p>}
            {!!total && (
              <ul ref={taskList} className={s.items}>
                {items.map((entry) => (
                  <li
                    key={entry.id}
                    className={s.item}
                    data-opening-task={entry.id}
                    data-dragging={dropHint?.id === entry.id}
                    data-drop={dropHint?.before === entry.id ? "before" : dropLast === entry.id ? "after" : undefined}
                  >
                    {item?.id === entry.id ? (
                      <ItemEditor item={item} mutate={mutate} close={() => setItem(null)} locked={false} />
                    ) : (
                      <>
                        {total > 1 && (
                          <button
                            id={"opening-grip-" + entry.id}
                            className={s.grip}
                            type="button"
                            aria-label={"จัดลำดับ " + entry.label}
                            aria-keyshortcuts="ArrowUp ArrowDown"
                            title="ลากเพื่อจัดลำดับ หรือใช้ปุ่มลูกศรขึ้นลง"
                            onPointerDown={event => startTaskDrag(event, entry.id)}
                            onPointerMove={moveTaskDrag}
                            onPointerUp={event => finishTaskDrag(event, true)}
                            onPointerCancel={event => finishTaskDrag(event, false)}
                            onLostPointerCapture={event => finishTaskDrag(event, false)}
                            onKeyDown={event => moveTaskByKey(event, entry.id)}
                          ><Icon name="grip" /></button>
                        )}
                        <label className={s.task} data-done={entry.done}>
                          <input type="checkbox" checked={entry.done} disabled={!data.open} onChange={(event) => void mutate({
                            action: "check", id: entry.id, done: event.target.checked, day: data.day,
                          })} />
                          <span>{entry.label}</span>
                        </label>
                        <button className={s.iconButton} type="button" aria-label={"แก้ไขรายการ " + entry.label} onClick={() => setItem(entry)}>
                          <Icon name="edit" />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {!total && <p className={s.help}>ใช้ปุ่มเพิ่มเพื่อสร้างรายการเปิดร้าน</p>}
          </>
        ) : !error && <p className={s.help} role="status">กำลังโหลด…</p>}
        {item && !item.label && <ItemEditor key={item.id} item={item} mutate={mutate} close={() => setItem(null)} locked={false} />}
      </section>

      <section ref={noteArea} className={s.card} aria-labelledby="branch-opening-notes">
        <header className={s.header}>
          <span className={s.mark}><Icon name="lock" /></span>
          <div>
            <h2 id="branch-opening-notes">โน้ตสำคัญ</h2>
            <small>แตะแถบเพื่อเปิดดู</small>
          </div>
          <button
            className={s.iconButton} type="button" aria-label="เพิ่มโน้ตสำคัญ" disabled={!data || busy}
            onClick={() => {
              hideNotes()
              setNote({ id: crypto.randomUUID(), color: "yellow", title: "", username: "", secret: "" })
            }}
          ><Icon name="plus" /></button>
        </header>

        {!!data?.notes.length && (
          <ul className={s.notes}>
            {data.notes.map((entry) => {
              const visible = revealed?.id === entry.id
              const detail = visible ? revealed.detail : undefined
              return (
                <li key={entry.id} data-color={entry.color} className={s.strip}>
                  <div onBlur={leaveNote}>
                    <button
                      type="button" aria-expanded={visible} aria-controls={"opening-note-" + entry.id}
                      className={s.stripButton} onClick={() => void showNote(entry.id)}
                    >
                      <span>{entry.title}</span>
                      <Icon name="down" />
                    </button>
                    <div id={"opening-note-" + entry.id} hidden={!visible}>
                      {visible && revealed.loading && <p className={s.help} role="status">กำลังเปิดโน้ต…</p>}
                      {detail && (
                        <div className={s.detail}>
                          <dl>
                            <dt>ชื่อผู้ใช้</dt>
                            <dd>{detail.username || "—"}</dd>
                            <dt>ข้อมูลสำคัญ</dt>
                            <dd>{detail.secret || "—"}</dd>
                          </dl>
                          <button type="button" className={s.editNote} disabled={busy} onClick={() => setNote({ ...entry, ...detail })}>แก้ไขโน้ต</button>
                          {note?.id === entry.id && <NoteEditor key={note.id} note={note} mutate={mutate} close={hideNotes} locked={busy} />}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {data && !data.notes.length && !note && <p className={s.help}>ยังไม่มีโน้ตสำคัญ</p>}
        {note && !note.title && (
          <div onBlur={leaveNote}>
            <NoteEditor key={note.id} note={note} mutate={mutate} close={hideNotes} locked={busy} />
          </div>
        )}
      </section>

      {error && (
        <div className={s.error} role="alert">
          <Icon name="notice" />
          <p>{error} <button type="button" onClick={() => { const retry=retryControl.current; setError(""); if(retry)void mutate(retry); else void load() }}>ลองอีกครั้ง</button></p>
        </div>
      )}
    </aside>
  )
}
