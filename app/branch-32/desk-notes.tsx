"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import type { DeskNote } from "@/lib/branch-32-note-types"
import {
  branchPhotoTypes, branchPhotoUrl, maxBranchPhotoSize, uploadBranchPhoto, type SignedBranchPhoto,
} from "./desk-photo"
import s from "./desk-notes.module.css"

const endpoint = "/api/branch-32/notes"
const photoEndpoint = endpoint + "/photo"

type PhotoDraft = { file: File; url: string; uploaded?: SignedBranchPhoto }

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
  commit,
  hold,
  missing,
  initiallyExpanded,
}: {
  note?: DeskNote
  newId?: string
  refresh: () => Promise<void>
  finish?: () => void
  commit: (id: string, note: DeskNote | null) => void
  hold: (id: string, pin: boolean) => void
  missing?: boolean
  initiallyExpanded?: boolean
}) {
  const [expanded, setExpanded] = useState(!!newId || !!initiallyExpanded)
  const [draft, setDraft] = useState<Draft | null>(
    newId ? { id: newId, title: "", text: "", expectedUpdatedAt: null } : null,
  )
  const [removeVersion, setRemoveVersion] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Draft | null>(null)
  const [removing, setRemoving] = useState(false)
  const [photoDraft, setPhotoDraft] = useState<PhotoDraft | null>()
  const picker = useRef<HTMLInputElement>(null)
  const lock = useRef(false)
  const id = note?.id ?? newId
  const localPhoto = photoDraft?.url
  const savedPhoto = !missing && note?.photo ? branchPhotoUrl(photoEndpoint, note.id, note.photo.imageId) : undefined
  const draftPhoto = photoDraft === undefined ? savedPhoto : localPhoto

  useEffect(() => () => {
    if (localPhoto) URL.revokeObjectURL(localPhoto)
  }, [localPhoto])

  function choosePhoto(file?: File) {
    if (!file || lock.current) return
    if (file.size > maxBranchPhotoSize) {
      setError("กรุณาเลือกภาพขนาดไม่เกิน 15 MB")
      return
    }
    setError("")
    setPhotoDraft({ file, url: URL.createObjectURL(file) })
  }

  const stale =
    draft &&
    note &&
    draft.expectedUpdatedAt !== (missing ? null : note.updatedAt)

  async function mutate(
    body:
      | ({ action: "save" } & Draft)
      | { action: "remove"; id: string | undefined; expectedUpdatedAt: string },
  ) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError("")
    if (body.action === "save") setPreview(body)
    else setRemoving(true)
    if (id) hold(id, true)
    try {
      let photo: SignedBranchPhoto | null | undefined
      if (body.action === "save" && photoDraft !== undefined) {
        if (photoDraft && !photoDraft.uploaded) {
          photoDraft.uploaded = await uploadBranchPhoto(photoEndpoint, body.id, photoDraft.file)
        }
        photo = photoDraft?.uploaded ?? null
      }
      const res = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, photo }),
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
      const result = (await res.json()) as { note?: DeskNote }
      if (id) {
        hold(id, false)
        commit(id, result.note ?? null)
        void refresh()
      }
      setDraft(null)
      setPhotoDraft(undefined)
      setRemoveVersion("")
      finish?.()
    } catch (e) {
      setExpanded(true)
      setError(e instanceof Error ? e.message : "เชื่อมต่อไม่สำเร็จ")
    } finally {
      setPreview(null)
      setRemoving(false)
      lock.current = false
      setBusy(false)
    }
  }

  function startEdit() {
    if (!note) return
    hold(note.id, true)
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

  if (removing) return null
  const shown = preview ?? note
  return (
    <article className={s.card}>
      {(!newId || preview) && (
        <button
          className={s.summary}
          type="button"
          aria-expanded={expanded}
          aria-controls={"note-body-" + id}
          onClick={() => setExpanded((v) => !v)}
        >
          <strong>{shown?.title}</strong>
          {preview && (
            <small className={s.pending} role="status">
              กำลังบันทึก
            </small>
          )}
          <span className={s.chevron} data-open={expanded} aria-hidden="true" />
        </button>
      )}
      <div hidden={!expanded} id={"note-body-" + id} className={s.body}>
        {draft && !preview ? (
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
            <div className={s.attachment}>
              {draftPhoto && <img src={draftPhoto} alt="ภาพแนบโน้ต" />}
              {missing && note?.photo && photoDraft === undefined && (
                <p className={s.copy}>โน้ตเดิมถูกลบแล้ว กรุณาแนบภาพใหม่หากต้องการเก็บภาพไว้ด้วย</p>
              )}
              <div className={s.actions}>
                <button type="button" className={s.attachButton} disabled={busy} onClick={() => picker.current?.click()}>
                  {draftPhoto ? "เปลี่ยนภาพ" : "แนบภาพ"}
                </button>
                {draftPhoto && (
                  <button type="button" disabled={busy} onClick={() => setPhotoDraft(null)}>เอาภาพออก</button>
                )}
              </div>
              <input
                ref={picker}
                type="file"
                accept={branchPhotoTypes}
                aria-label="เลือกภาพสำหรับโน้ต"
                hidden
                onChange={(event) => {
                  choosePhoto(event.target.files?.[0])
                  event.target.value = ""
                }}
              />
            </div>
            {stale && (
              <div className={s.conflict}>
                <strong>
                  {missing ? "โน้ตถูกลบจากอีกเครื่อง" : "ข้อมูลล่าสุด"}
                </strong>
                {!missing && <p>{note.title}</p>}
                {!missing && <p>{note.text}</p>}
                {!missing && (savedPhoto ? (
                  <a className={s.attachment} href={savedPhoto} target="_blank" rel="noreferrer">
                    <img src={savedPhoto} alt="ภาพแนบล่าสุดจากอีกเครื่อง" />
                  </a>
                ) : <p>ข้อมูลล่าสุดไม่มีภาพแนบ</p>)}
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      ...draft,
                      expectedUpdatedAt: missing ? null : note.updatedAt,
                    })
                  }
                >
                  {missing
                    ? "เก็บฉบับนี้เป็นโน้ตใหม่"
                    : "ใช้ฉบับที่กำลังแก้ต่อ"}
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
                  setPhotoDraft(undefined)
                  if (id) {
                    hold(id, false)
                    if (missing) commit(id, null)
                  }
                  finish?.()
                }}
              >
                ยกเลิก
              </button>
            </div>
          </form>
        ) : (
          shown && (
            <>
              {(shown.text || !(preview ? draftPhoto : savedPhoto)) && (
                <p className={s.copy}>{shown.text || "ยังไม่มีข้อความ"}</p>
              )}
              {preview ? (
                draftPhoto && <div className={s.attachment}><img src={draftPhoto} alt="ภาพแนบโน้ต" /></div>
              ) : savedPhoto && (
                <a className={s.attachment} href={savedPhoto} target="_blank" rel="noreferrer">
                  <img src={savedPhoto} alt="เปิดภาพแนบโน้ตขนาดเต็ม" loading="lazy" />
                </a>
              )}
              {preview ? null : removeVersion ? (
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
                  <button
                    disabled={busy}
                    onClick={() => {
                      setRemoveVersion("")
                      if (id) {
                        hold(id, false)
                        if (missing) commit(id, null)
                      }
                    }}
                  >
                    ยกเลิก
                  </button>
                </div>
              ) : (
                <div className={s.actions}>
                  <button onClick={startEdit}>แก้ไข</button>
                  <button
                    onClick={() => {
                      setError("")
                      if (note) {
                        hold(note.id, true)
                        setRemoveVersion(note.updatedAt)
                      }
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
            {missing && !draft && id && (
              <button
                onClick={() => {
                  hold(id, false)
                  commit(id, null)
                }}
              >
                ปิด
              </button>
            )}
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
  const [lastCreated, setLastCreated] = useState("")
  const seq = useRef(0)
  const pinned = useRef(new Set<string>())
  const [missing, setMissing] = useState(new Set<string>())
  function hold(id: string, pin: boolean) {
    if (pin) pinned.current.add(id)
    else pinned.current.delete(id)
  }
  function commit(id: string, saved: DeskNote | null) {
    if (saved && id === newId) setLastCreated(id)
    seq.current++
    setMissing((prev) => {
      const copy = new Set(prev)
      copy.delete(id)
      return copy
    })
    setNotes((prev) =>
      [...(saved ? [saved] : []), ...prev.filter((n) => n.id !== id)].sort(
        (a, b) => b.createdAt.localeCompare(a.createdAt),
      ),
    )
  }
  const refresh = useCallback(async () => {
    if (document.hidden) return
    const ticket = ++seq.current
    try {
      const res = await fetch(endpoint, { cache: "no-store" })
      if (!res.ok) throw Error()
      const data: { notes: DeskNote[] } = await res.json()
      if (ticket === seq.current) {
        const received = new Set(data.notes.map((n) => n.id))
        const deleted = new Set(
          [...pinned.current].filter((id) => !received.has(id)),
        )
        setMissing(deleted)
        setNotes((prev) => [
          ...data.notes,
          ...prev.filter((n) => deleted.has(n.id)),
        ])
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
          note={notes.find((n) => n.id === newId)}
          hold={hold}
          commit={commit}
          refresh={refresh}
          finish={() => {
            hold(newId, false)
            setNewId("")
          }}
        />
      )}
      {notes
        .filter((note) => note.id !== newId)
        .map((note) => (
          <NoteCard
            key={note.id}
            note={note}
            refresh={refresh}
            hold={hold}
            commit={commit}
            missing={missing.has(note.id)}
            initiallyExpanded={lastCreated === note.id}
          />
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
