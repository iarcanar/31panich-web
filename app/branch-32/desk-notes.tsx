"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import type { DeskNote } from "@/lib/branch-32-note-types"
import s from "./desk-notes.module.css"

const endpoint = "/api/branch-32/notes"

type Draft = {
  id: string
  title: string
  text: string
  expectedUpdatedAt: string | null
}

function NoteCard({
  note,
  newId,
  refresh,
  finish,
}: {
  note?: DeskNote
  newId?: string
  refresh: () => Promise<void>
  finish?: () => void
}) {
  const [expanded, setExpanded] = useState(!!newId)
  const [draft, setDraft] = useState<Draft | null>(
    newId ? { id: newId, title: "", text: "", expectedUpdatedAt: null } : null,
  )
  const [removeVersion, setRemoveVersion] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const id = note?.id ?? newId
  const stale = draft && note && draft.expectedUpdatedAt !== note.updatedAt

  async function mutate(body: object) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError("")
    try {
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        if (res.status === 409) {
          await refresh()
          setRemoveVersion("")
          throw Error(
            "โน้ตนี้มีการเปลี่ยนแปลงจากอีกเครื่อง กรุณาตรวจข้อมูลล่าสุด",
          )
        }
        const data = await res.json().catch(() => ({}))
        throw Error(data.error || "บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง")
      }
      await refresh()
      setDraft(null)
      setRemoveVersion("")
      finish?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : "เชื่อมต่อไม่สำเร็จ")
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  function startEdit() {
    if (!note) return
    setError("")
    setDraft({
      id: note.id,
      title: note.title,
      text: note.text,
      expectedUpdatedAt: note.updatedAt,
    })
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    if (draft && draft.title.trim() && !stale)
      void mutate({ ...draft, title: draft.title.trim(), action: "save" })
  }

  return (
    <article className={s.card}>
      {!newId && (
        <button
          className={s.summary}
          type="button"
          aria-expanded={expanded}
          aria-controls={"note-body-" + id}
          onClick={() => setExpanded((v) => !v)}
        >
          <strong>{note?.title}</strong>
          <span className={s.chevron} data-open={expanded} aria-hidden="true" />
        </button>
      )}
      <div hidden={!expanded} id={"note-body-" + id} className={s.body}>
        {draft ? (
          <form className={s.form} onSubmit={submit}>
            <label>
              หัวข้อ
              <input
                autoFocus
                required
                maxLength={120}
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
              />
            </label>
            <label>
              ข้อความ
              <textarea
                rows={4}
                maxLength={8000}
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
            </label>
            {stale && (
              <div className={s.conflict}>
                <strong>ข้อมูลล่าสุด</strong>
                <p>{note.title}</p>
                <p>{note.text}</p>
                <button
                  type="button"
                  onClick={() =>
                    setDraft({ ...draft, expectedUpdatedAt: note.updatedAt })
                  }
                >
                  ใช้ฉบับที่กำลังแก้ต่อ
                </button>
              </div>
            )}
            <div className={s.actions}>
              <button
                className={s.save}
                disabled={busy || !!stale || !draft.title.trim()}
              >
                {busy ? "กำลังบันทึก…" : "บันทึก"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setError("")
                  setDraft(null)
                  finish?.()
                }}
              >
                ยกเลิก
              </button>
            </div>
          </form>
        ) : (
          note && (
            <>
              <p className={s.copy}>{note.text || "ยังไม่มีข้อความ"}</p>
              {removeVersion ? (
                <div className={s.confirm}>
                  <span>ลบโน้ตนี้?</span>
                  <button
                    disabled={busy}
                    onClick={() =>
                      mutate({
                        action: "remove",
                        id,
                        expectedUpdatedAt: removeVersion,
                      })
                    }
                  >
                    ยืนยันลบ
                  </button>
                  <button disabled={busy} onClick={() => setRemoveVersion("")}>
                    ยกเลิก
                  </button>
                </div>
              ) : (
                <div className={s.actions}>
                  <button onClick={startEdit}>แก้ไข</button>
                  <button
                    onClick={() => {
                      setError("")
                      setRemoveVersion(note.updatedAt)
                    }}
                  >
                    ลบ
                  </button>
                </div>
              )}
            </>
          )
        )}
        {error && (
          <p role="alert" className={s.error}>
            {error}
          </p>
        )}
      </div>
    </article>
  )
}

export default function DeskNotes() {
  const [notes, setNotes] = useState<DeskNote[]>([])
  const [newId, setNewId] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const seq = useRef(0)
  const refresh = useCallback(async () => {
    if (document.hidden) return
    const ticket = ++seq.current
    try {
      const res = await fetch(endpoint, { cache: "no-store" })
      if (!res.ok) throw Error()
      const data: { notes: DeskNote[] } = await res.json()
      if (ticket === seq.current) {
        setNotes(data.notes)
        setError(false)
      }
    } catch {
      if (ticket === seq.current) setError(true)
    } finally {
      if (ticket === seq.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
    window.addEventListener("branch-32:notes", refresh)
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      seq.current++
      window.removeEventListener("branch-32:notes", refresh)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [refresh])
  return (
    <aside className={s.panel} aria-labelledby="desk-note-heading">
      <header className={s.head}>
        <h2 id="desk-note-heading">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <path d="M5 3h14v12l-6 6H5z M13 21v-6h6 M8 8h8m-8 4h5" />
          </svg>
          Note
        </h2>
        <button
          type="button"
          className={s.add}
          aria-label="เพิ่มโน้ต"
          title="เพิ่มโน้ต"
          disabled={!!newId}
          onClick={() => setNewId(crypto.randomUUID())}
        >
          ＋
        </button>
      </header>
      {newId && (
        <NoteCard
          key={newId}
          newId={newId}
          refresh={refresh}
          finish={() => setNewId("")}
        />
      )}
      {notes
        .filter((note) => note.id !== newId)
        .map((note) => (
          <NoteCard key={note.id} note={note} refresh={refresh} />
        ))}
      {error && (
        <p className={s.error} role="alert">
          โหลดโน้ตไม่สำเร็จ{" "}
          <button type="button" onClick={refresh}>
            ลองอีกครั้ง
          </button>
        </p>
      )}
      {!notes.length && !newId && !error && (
        <p className={s.empty}>{loading ? "กำลังโหลดโน้ต…" : "ยังไม่มีโน้ต"}</p>
      )}
    </aside>
  )
}
