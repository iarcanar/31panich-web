"use client"

import { useCallback, useRef, useState } from "react"
import type { Task, TaskItem, TaskProductRef, TaskStatus, TaskType, TaskAttachment } from "@/types/task"
import {
  STATUS_META,
  STATUS_ORDER,
  PRIORITY_META,
  TYPE_META,
  TYPE_ORDER,
  cldThumb,
  relativeThai,
  fmtDueDate,
  isOverdue,
  fmtBaht,
} from "./status"
import { attachmentFilename, downloadOne, downloadAll } from "./download"
import { TaskLightbox, DownloadIcon, type LightboxImage } from "./TaskLightbox"

// ─── ความกว้างรูป (px) ─────────────────────────────────────
// ทุกความกว้างที่ไม่ซ้ำ = Cloudinary transformation เพิ่ม 1 ครั้งต่อรูป → ใช้แค่ 2 ค่านี้
// (+ 1600 ใน TaskLightbox, + 120 ของรูปสินค้าซึ่งใช้ร่วมกับ TaskProductPicker อยู่แล้ว)
const STRIP_W = 200 // แถบรูปในการ์ดย่อ + ภาพรองพื้นของ lightbox
const GRID_W = 480 // ตารางรูปในการ์ดกาง

/** การ์ดย่อโชว์รูปได้กี่ช่อง — ช่องสุดท้ายกลายเป็น "+N" ถ้ามีมากกว่านี้ */
const STRIP_MAX = 6
/** การ์ดย่อสรุปได้กี่รายการ ก่อนขึ้น "+ อีก N รายการ" */
const SUMMARY_MAX_ITEMS = 3

/** ชื่อที่ TaskEditor ตั้งให้เองตอนพนักงานไม่ได้พิมพ์ ("รายการ 1" / "สินค้าจัดโปร 2" / "ชุดขายคู่ 1")
 *  — ไม่มีข้อมูลอะไร ไม่ควรเอามาโชว์เป็นหัวข้อ */
const AUTO_TITLE_RE = new RegExp(`^(${TYPE_ORDER.map((t) => TYPE_META[t].cardWord).join("|")}) \\d+$`)

/** ข้อความบรีฟสำหรับวางใน Photoshop/LINE/โปรแกรมออกแบบ — ให้พี่ธีอ่านรู้เรื่องทันทีไม่ต้องเปิดระบบ */
function formatTaskBrief(task: Task): string {
  const metaParts = [TYPE_META[task.type].label]
  if (task.priority === "urgent") metaParts.push(PRIORITY_META.urgent.label)
  if (task.dueDate) metaParts.push(`ต้องการภายใน ${fmtDueDate(task.dueDate)}`)

  const lines = [`[${task.code}] ${task.title}`, `ประเภท: ${metaParts.join(" · ")}`, ""]

  task.items.forEach((item, i) => {
    lines.push(`${i + 1}. ${item.title || `รายการ ${i + 1}`}`)
    item.products.forEach((p) => {
      // สินค้านอกระบบไม่มี SKU/ราคา — อย่าให้เหลือ "( ) ฿0" ค้างในบรีฟที่พี่ธีจะก๊อปไปใช้
      const parts = [p.name]
      if (p.sku.trim()) parts.push(`(${p.sku.trim()})`)
      if (p.price > 0) parts.push(fmtBaht(p.price))
      if (p.note && p.note.trim()) parts.push(`— ${p.note.trim()}`)
      lines.push(`   - ${parts.join(" ")}`)
    })
    if (item.detail.trim()) lines.push(`   หมายเหตุ: ${item.detail.trim()}`)
    if (item.attachments.length > 0) {
      lines.push(`   รูป ${item.attachments.length} ใบ`)
    }
  })

  return lines.join("\n")
}

/** "2000×2000 · 320KB" — ขนาดต้นฉบับ ให้ทีมทำสื่อรู้ก่อนโหลดว่ารูปใหญ่พอไหม */
function fmtImageMeta(a: TaskAttachment): string {
  const parts: string[] = []
  if (a.width && a.height) parts.push(`${a.width}×${a.height}`)
  if (a.bytes) {
    parts.push(
      a.bytes < 1024 * 1024
        ? `${Math.max(1, Math.round(a.bytes / 1024))}KB`
        : `${(a.bytes / 1024 / 1024).toFixed(1)}MB`
    )
  }
  return parts.join(" · ")
}

/** หมายเหตุสินค้าเป็นข้อความอิสระ → แสดงตามที่พิมพ์ ห้ามเดาว่าเป็นราคา
 *  ยกเว้นกรณีเดียว: ใบงาน "โปรแลกแต้ม" ที่พิมพ์มาแค่ตัวเลข ("150") — ช่องนั้นถามว่า
 *  "ใช้กี่แต้ม?" อยู่แล้ว จึงเติมหน่วยให้อ่านรู้เรื่อง */
function fmtNote(note: string, type: TaskType): string {
  const n = note.trim()
  return type === "points_reward" && /^\d[\d,]*$/.test(n) ? `${n} แต้ม` : n
}

interface ItemSummary {
  /** ชื่อที่มีความหมายของรายการ — ไม่ใช่ชื่ออัตโนมัติ */
  name: string
  /** ข้อมูลรองต่อจากชื่อ (สินค้า / รายละเอียด) — ว่างได้ */
  sub: string
  /** แต้ม / ราคาชุด ที่พนักงานพิมพ์ไว้กับสินค้า — ว่างได้ */
  note: string
  /** ชื่อที่พนักงานพิมพ์เองจริงๆ (ไม่ใช่ชื่ออัตโนมัติ และไม่ใช่ชื่อที่ดึงมาจากสินค้า) — ว่างได้ */
  ownTitle: string
  isBundle: boolean
}

/** สรุป 1 รายการให้อ่านรู้เรื่องในบรรทัดเดียว
 *  ลำดับการหาชื่อ: ชื่อที่พิมพ์เอง → ชื่อสินค้า → บรรทัดแรกของรายละเอียด → ชื่ออัตโนมัติ */
function summarizeItem(item: TaskItem, index: number, type: TaskType): ItemSummary {
  const title = (item.title || "").trim()
  const productNames = item.products
    .map((p) => p.name.trim())
    .filter(Boolean)
    .join(" + ")
  const detailLines = (item.detail || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
  // ชื่อที่ TaskEditor ดึงมาจากชื่อสินค้าตอนบันทึก ("A + B") ก็ไม่นับเป็นชื่อที่พิมพ์เอง
  // เทียบแบบยุบช่องว่าง เพราะคีย์บอร์ดมือถือชอบเติมเว้นวรรคท้ายชื่อสินค้า
  const squash = (v: string) => v.replace(/\s+/g, " ").trim()
  const ownTitle =
    title && !AUTO_TITLE_RE.test(title) && squash(title) !== squash(productNames) ? title : ""
  const rawNote = item.products.find((p) => p.note && p.note.trim())?.note ?? ""
  const base = {
    ownTitle,
    note: rawNote ? fmtNote(rawNote, type) : "",
    isBundle: item.products.length >= 2,
  }

  if (ownTitle) {
    return { ...base, name: ownTitle, sub: [productNames, detailLines.join(" ")].filter(Boolean).join(" · ") }
  }
  if (productNames) return { ...base, name: productNames, sub: detailLines.join(" ") }
  if (detailLines.length > 0) return { ...base, name: detailLines[0], sub: detailLines.slice(1).join(" ") }
  return { ...base, name: title || `${TYPE_META[type].cardWord} ${index + 1}`, sub: "" }
}

const TEAL_BTN =
  "inline-flex items-center justify-center gap-1.5 min-w-0 rounded-lg bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/25 text-teal-300 font-medium transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"

/** โครงเนื้อการ์ด 2 คอลัมน์ (ใช้ทั้งตอนย่อและตอนกาง — กางแล้วคือการ์ดใบเดิมที่ "โตขึ้น"):
 *  ซ้าย = รูป ~40% · ขวา = รายละเอียด ~60% · มือถือเรียงซ้อน (รูป → รายละเอียด)
 *  ใบงานที่ไม่มีรูปไม่ใช้ class นี้ → รายละเอียดกินเต็มความกว้าง ไม่มีกล่องซ้ายเปล่า */
const BODY_COLS =
  "grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-4 md:items-start"

/** กรอบ "ก้อน" เนื้อหา — กล่องรูป, กล่องรายการ, กล่องสรุปตอนย่อ ใช้หน้าตาเดียวกัน */
const BOX = "bg-[#1a1a28] border border-white/10 rounded-lg"

export function TaskCard({
  task,
  canChangeStatus,
  onChanged,
  onEdit,
  onDelete,
}: {
  task: Task
  /** เฉพาะ admin (ทีมทำสื่อ) เท่านั้นที่เดินสถานะได้ — manager สั่งงาน/แก้ไข/ลบได้ตามเดิม */
  canChangeStatus: boolean
  onChanged: (t: Task) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [commentText, setCommentText] = useState("")
  const [sendingComment, setSendingComment] = useState(false)
  /** ลำดับรูป (นับรวมทั้งใบงาน) ที่เปิดดูเต็มจออยู่ — null = ปิด */
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [taskDownload, setTaskDownload] = useState<{ done: number; total: number } | null>(null)
  const [briefCopied, setBriefCopied] = useState(false)
  const cardRef = useRef<HTMLDivElement>(null)
  const closeLightbox = useCallback(() => setLightboxIndex(null), [])

  const meta = STATUS_META[task.status]
  const overdue = isOverdue(task.dueDate, task.status)
  const isDone = task.status === "done"
  const isUrgent = task.priority === "urgent"
  // งานที่เสร็จแล้วไม่ต้องตะโกนว่าด่วนอีก — ขอบแดง/ป้ายแดงเก็บไว้ให้งานที่ยังค้าง
  const urgentActive = isUrgent && !isDone
  const multiItem = task.items.length > 1
  const legacyDescription = (task.description || "").trim()

  const summaries = task.items.map((item, i) => summarizeItem(item, i, task.type))
  const hasPreview = Boolean(legacyDescription) || summaries.length > 0

  /** รูปทั้งหมดของใบงาน เรียงตามลำดับรายการ/รูปจริง — ชุดเดียวใช้ทั้งแถบรูป, ตารางรูป,
   *  lightbox และ "ดาวน์โหลดรูปทั้งหมด"
   *  itemOffsets[i]   = ตำแหน่งใน gallery ของรูปแรกในรายการที่ i
   *  galleryItemNo[g] = เลขรายการ (เริ่ม 1) ของรูปที่ g — เลขเดียวกับป้ายบนกล่องรายการ */
  const gallery: LightboxImage[] = []
  const itemOffsets: number[] = []
  const galleryItemNo: number[] = []
  task.items.forEach((item, itemIndex) => {
    itemOffsets.push(gallery.length)
    const caption = multiItem ? `${itemIndex + 1}. ${summaries[itemIndex].name}` : summaries[itemIndex].name
    item.attachments.forEach((attachment, imageIndex) => {
      galleryItemNo.push(itemIndex + 1)
      gallery.push({
        url: attachment.url,
        thumb: cldThumb(attachment.url, STRIP_W),
        filename: attachmentFilename({
          taskCode: task.code,
          taskTitle: task.title,
          itemIndex,
          imageIndex,
          attachment,
        }),
        caption,
        meta: fmtImageMeta(attachment),
        width: attachment.width,
        height: attachment.height,
      })
    })
  })
  const imageCount = gallery.length

  const metaText = `โดย ${task.createdBy.name} · ${
    isDone && task.doneAt ? `เสร็จ ${relativeThai(task.doneAt)}` : relativeThai(task.updatedAt)
  }`

  async function handleDownloadAllImages() {
    if (taskDownload || imageCount === 0) return
    setTaskDownload({ done: 0, total: imageCount })
    try {
      await downloadAll(gallery, (done, total) => setTaskDownload({ done, total }))
    } finally {
      setTaskDownload(null)
    }
  }

  const downloadProgressLabel = taskDownload
    ? `กำลังโหลด ${Math.min(taskDownload.done + 1, taskDownload.total)}/${taskDownload.total}...`
    : null

  async function handleCopyBrief() {
    const text = formatTaskBrief(task)
    try {
      if (!navigator.clipboard) throw new Error("no clipboard")
      await navigator.clipboard.writeText(text)
      setBriefCopied(true)
      setTimeout(() => setBriefCopied(false), 2000)
    } catch {
      alert("คัดลอกไม่สำเร็จ ลองเลือกข้อความในใบงานแล้วคัดลอกเอง")
    }
  }

  // ⚠ ส่ง { status } เดี่ยวๆ เท่านั้น — ห้ามพ่วง items (API จะมองว่ารูปหายแล้วลบไฟล์ทิ้งถาวร
  //   ดู docs/task-board.md §6.2)
  async function putStatus(next: TaskStatus) {
    setBusy(true)
    setSaveError(null)
    try {
      const res = await fetch(`/api/admin/tasks/${task.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      })
      if (!res.ok) throw new Error()
      const updated: Task = await res.json()
      onChanged(updated)
    } catch {
      setSaveError("บันทึกไม่สำเร็จ ลองอีกครั้ง")
    } finally {
      setBusy(false)
    }
  }

  async function sendComment() {
    const text = commentText.trim()
    if (!text) return
    setSendingComment(true)
    setSaveError(null)
    try {
      const res = await fetch(`/api/admin/tasks/${task.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      })
      if (!res.ok) throw new Error()
      const updated: Task = await res.json()
      onChanged(updated)
      setCommentText("")
    } catch {
      setSaveError("บันทึกไม่สำเร็จ ลองอีกครั้ง")
    } finally {
      setSendingComment(false)
    }
  }

  function toggle() {
    setExpanded((v) => !v)
  }

  /** ปุ่ม "ย่อ" ท้ายการ์ด — การ์ดยาวหดแล้วหน้าจอจะไปค้างอยู่ที่ใบอื่น จึงเลื่อนกลับมาที่หัวใบนี้ */
  function collapseFromBottom() {
    setExpanded(false)
    requestAnimationFrame(() => cardRef.current?.scrollIntoView({ block: "nearest" }))
  }

  return (
    <div
      ref={cardRef}
      className={`bg-[#13131d] border border-white/10 rounded-xl p-3 scroll-mt-36 md:scroll-mt-14 ${
        urgentActive ? "border-l-2 border-l-red-500" : ""
      }`}
    >
      {/* ══ 1. แถบบน (โซนสถานะ) — เต็มความกว้าง · กดเพื่อย่อ/กาง ══
          ป้ายสถานะ/ด่วน/เลขใบงาน/กำหนดส่ง → ชื่องาน → แถบความคืบหน้า (ที่เดียว) ไม่มีอย่างอื่น
          ข้างในเป็น <span> ล้วน เพราะอยู่ใน <button> */}
      <button
        type="button"
        onClick={toggle}
        aria-expanded={expanded}
        className="block w-full min-h-[44px] text-left cursor-pointer"
      >
        <span className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className={`shrink-0 text-[13px] px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${meta.pill}`}>
            {meta.label}
          </span>
          {isUrgent && (
            <span
              className={`shrink-0 text-[13px] px-1.5 py-0.5 rounded border font-medium whitespace-nowrap ${
                urgentActive
                  ? "bg-red-500/10 text-red-400 border-red-500/30"
                  : "bg-white/5 text-[#94a3b8] border-white/10"
              }`}
            >
              {PRIORITY_META.urgent.label}
            </span>
          )}
          <span className="shrink-0 font-mono text-[14px] text-[#94a3b8] whitespace-nowrap">{task.code}</span>
          {task.dueDate && (
            <span
              className={`ml-auto shrink-0 whitespace-nowrap text-[14px] ${
                overdue ? "text-red-400 font-medium" : "text-[#94a3b8]"
              }`}
            >
              {overdue ? `เลยกำหนด ${fmtDueDate(task.dueDate)}` : `ต้องการภายใน ${fmtDueDate(task.dueDate)}`}
            </span>
          )}
        </span>

        {/* ชื่องาน + ลูกศร
            ⚠ อย่าใส่ `block` คู่กับ `line-clamp-*` — Tailwind วาง display utilities ไว้หลัง line-clamp
              display:block จะทับ -webkit-box แล้วการตัดบรรทัดไม่ทำงาน */}
        <span className="mt-1.5 flex items-start gap-2">
          <span
            className={`flex-1 min-w-0 text-[17px] leading-snug font-semibold th-text ${
              expanded ? "" : "line-clamp-2"
            } ${isDone ? "text-[#cbd5e1]" : "text-white"}`}
          >
            {task.title}
          </span>
          <svg
            className={`shrink-0 mt-0.5 w-5 h-5 text-[#94a3b8] transition-transform ${expanded ? "rotate-180" : ""}`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
          </svg>
        </span>

        {/* ย่อ = แถบสีล้วน (คำบอกสถานะอยู่ที่ป้ายด้านบนแล้ว) · กาง = มีชื่อขั้นใต้แถบ */}
        <StatusTrack status={task.status} showLabels={expanded} className="mt-2.5" />
      </button>

      {/* ══ การ์ดย่อ — โครงเดียวกับตอนกางแต่ฉบับย่อ: แถบรูปเล็ก (ซ้าย) + กล่องสรุป (ขวา) ══ */}
      {!expanded && (
        <>
          {(imageCount > 0 || hasPreview) && (
            <div className={`mt-3 ${imageCount > 0 && hasPreview ? BODY_COLS : ""}`}>
              {/* แตะรูป = ดูเต็มจอทันที ไม่ต้องกางการ์ด */}
              {imageCount > 0 && (
                <div className="min-w-0 flex gap-1.5 overflow-x-auto scrollbar-hide md:flex-wrap md:overflow-x-visible">
                  {gallery.slice(0, STRIP_MAX).map((g, i) => {
                    const more = i === STRIP_MAX - 1 ? imageCount - STRIP_MAX : 0
                    return (
                      <button
                        key={`${g.url}-${i}`}
                        type="button"
                        onClick={() => setLightboxIndex(i)}
                        aria-label={`ดูรูปที่ ${i + 1} จาก ${imageCount} รูป`}
                        className="relative shrink-0 w-16 h-16 rounded-lg overflow-hidden bg-[#1e1e2e] border border-white/10 hover:border-white/40 transition-colors cursor-zoom-in"
                      >
                        <ThumbImg src={g.thumb} />
                        {more > 0 && (
                          <span className="absolute inset-0 bg-black/70 flex items-center justify-center text-[15px] font-semibold text-white">
                            +{more}
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}

              {/* กล่องสรุป — รายการเดียว: ชื่อ + รายละเอียดย่อ · หลายรายการ: บรรทัดละรายการ (สูงสุด 3)
                  กดเพื่อกางได้เหมือนแถบบน (คีย์บอร์ดใช้ปุ่มแถบบน) */}
              {hasPreview && (
                <div onClick={toggle} className={`min-w-0 px-3 py-2 space-y-1 cursor-pointer ${BOX}`}>
                  {legacyDescription && (
                    <p className="text-[14px] leading-5 text-[#94a3b8] th-text line-clamp-2">{legacyDescription}</p>
                  )}
                  {summaries.slice(0, SUMMARY_MAX_ITEMS).map((s, i) => (
                    <div key={task.items[i].id} className="flex items-start gap-2 min-w-0">
                      {multiItem && <NumBadge n={i + 1} />}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start gap-2 min-w-0">
                          <div
                            className={`flex-1 min-w-0 text-[15px] leading-[22px] text-[#e2e8f0] ${
                              multiItem ? "truncate" : "th-text line-clamp-2"
                            }`}
                          >
                            {s.name}
                          </div>
                          {s.note && (
                            <NoteChip text={s.note} bundle={s.isBundle} className="text-[13px] max-w-[45%]" />
                          )}
                        </div>
                        {s.sub && <div className="text-[14px] leading-5 text-[#94a3b8] truncate">{s.sub}</div>}
                      </div>
                    </div>
                  ))}
                  {summaries.length > SUMMARY_MAX_ITEMS && (
                    <div className="text-[14px] text-[#64748b] whitespace-nowrap">
                      + อีก {summaries.length - SUMMARY_MAX_ITEMS} รายการ
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mt-2 flex items-center gap-2 min-w-0">
            {imageCount > 0 && (
              <button
                type="button"
                disabled={!!taskDownload}
                onClick={handleDownloadAllImages}
                className={`shrink-0 h-9 px-2.5 text-[14px] ${TEAL_BTN}`}
              >
                <DownloadIcon />
                {downloadProgressLabel ?? (
                  <>
                    <span className="sm:hidden">โหลด {imageCount} รูป</span>
                    <span className="hidden sm:inline">ดาวน์โหลดรูปทั้งหมด ({imageCount})</span>
                  </>
                )}
              </button>
            )}
            <div
              onClick={toggle}
              className="flex-1 min-w-0 min-h-[36px] flex items-center justify-end gap-2 text-[14px] text-[#64748b] cursor-pointer"
            >
              {task.comments.length > 0 && (
                <span className="shrink-0 text-[#cbd5e1] whitespace-nowrap">คุยงาน {task.comments.length}</span>
              )}
              <span className="truncate min-w-0">{metaText}</span>
            </div>
          </div>
        </>
      )}

      {/* ══ การ์ดกาง — ทุกอย่างอยู่ชั้นเดียว ไม่มีกางซ้อน ══ */}
      {expanded && (
        <>
          {/* ── 2. เนื้องาน: ซ้าย = รูป · ขวา = กล่องรายละเอียด (กล่องละ 1 รายการ) ── */}
          <div className={`mt-3 ${imageCount > 0 ? BODY_COLS : ""}`}>
            {/* มือถือ: กล่องรายละเอียดขึ้นก่อนรูป (order) — ใบที่มีรูปเยอะ ตารางรูปยาวจนดันข้อความงานตกจอ
                desktop: รูปซ้าย / รายละเอียดขวา ตามเลย์เอาท์ของเจ้าของ */}
            {imageCount > 0 && (
              <div className={`order-2 md:order-1 min-w-0 p-2.5 ${BOX}`}>
                <div className="text-[14px] font-medium text-[#cbd5e1] whitespace-nowrap">
                  รูปต้นฉบับ {imageCount} รูป
                </div>
                {/* รูปเดียว = ปุ่มใต้รูปคือปุ่มเดียวกัน ไม่ต้องมีปุ่ม "ทั้งหมด" ซ้ำ */}
                {imageCount > 1 && (
                  <button
                    type="button"
                    disabled={!!taskDownload}
                    onClick={handleDownloadAllImages}
                    className={`mt-2 w-full h-11 px-3 text-[15px] ${TEAL_BTN}`}
                  >
                    <DownloadIcon />
                    <span className="truncate">
                      {downloadProgressLabel ?? `ดาวน์โหลดรูปทั้งหมด (${imageCount})`}
                    </span>
                  </button>
                )}
                {/* แตะรูป = ดูเต็มจอ · ทุกรูปมีปุ่มโหลดของตัวเองแบบเห็นตลอด (มือถือไม่มี hover)
                    หลายรายการ → เลขมุมรูปตรงกับเลขบนกล่องรายละเอียด */}
                <div className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {gallery.map((g, gi) => (
                    <ImageCell
                      key={`${g.url}-${gi}`}
                      image={g}
                      badge={multiItem ? galleryItemNo[gi] : null}
                      onOpen={() => setLightboxIndex(gi)}
                    />
                  ))}
                </div>
                {imageCount > 1 && (
                  <p className="mt-2 text-[13px] text-[#64748b] th-text">
                    เบราว์เซอร์อาจถามอนุญาตดาวน์โหลดหลายไฟล์ — กดอนุญาตครั้งเดียว
                  </p>
                )}
              </div>
            )}

            <div className="order-1 md:order-2 min-w-0 space-y-2.5">
              {/* รายละเอียดระดับใบงาน — ของเดิม (legacy) โชว์เฉพาะใบเก่าที่มีข้อความ */}
              {legacyDescription && (
                <div className={`p-3 space-y-2 ${BOX}`}>
                  <div className="text-[14px] leading-[22px] font-medium text-[#94a3b8]">รายละเอียดงาน (ของเดิม)</div>
                  <DetailText text={legacyDescription} />
                </div>
              )}
              {task.items.map((item, i) => {
                const images = gallery.slice(itemOffsets[i], itemOffsets[i] + item.attachments.length)
                // ปุ่มโหลดเฉพาะรายการมีประโยชน์เมื่อไม่ซ้ำกับปุ่มอื่นเท่านั้น:
                // รูปเดียว = ปุ่มใต้รูปพอ · รายการเดียวที่มีรูป = "ดาวน์โหลดรูปทั้งหมด" พอ
                const showItemDownload = images.length >= 2 && images.length < imageCount
                return (
                  <TaskItemBox
                    key={item.id}
                    item={item}
                    index={i}
                    type={task.type}
                    summary={summaries[i]}
                    showBadge={multiItem}
                    images={images}
                    showItemDownload={showItemDownload}
                  />
                )
              })}
              {!hasPreview && <p className="text-[14px] text-[#64748b]">ใบงานนี้ยังไม่มีรายละเอียด</p>}
            </div>
          </div>

          {/* ── 3. โซนลงมือทำ — แยกจากเนื้องานด้วยเส้นคั่น: สถานะ · คัดลอกบรีฟ · คุยงาน · แก้ไข/ลบ ── */}
          <div className="mt-4 pt-4 border-t border-white/10 space-y-4">
            {saveError && (
              <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-[15px] px-3 py-2 rounded-lg">
                {saveError}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
              {/* ปุ่มเดินสถานะโชว์เฉพาะ admin · ไม่ใช่ admin บอกเหตุผลว่าทำไมไม่มีปุ่ม (ห้าม disable เงียบๆ)
                  แถบความคืบหน้าอยู่ที่แถบบนแล้ว ไม่วาดซ้ำ */}
              {canChangeStatus ? (
                <>
                  {meta.next && meta.nextLabel && meta.nextBtn && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => putStatus(meta.next as TaskStatus)}
                      className={`h-12 w-full sm:w-auto sm:min-w-[220px] px-6 rounded-lg text-[17px] font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${meta.nextBtn}`}
                    >
                      {meta.nextLabel}
                    </button>
                  )}
                  {meta.prev && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => putStatus(meta.prev as TaskStatus)}
                      className="min-h-[36px] px-1 text-center sm:text-left text-[14px] text-[#94a3b8] hover:text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      ย้อนกลับเป็น &quot;{STATUS_META[meta.prev].label}&quot;
                    </button>
                  )}
                </>
              ) : (
                <p className="flex-1 min-w-0 text-[14px] text-[#94a3b8] th-text">
                  ความคืบหน้าปรับโดยทีมทำสื่อ (Admin) — สั่งงาน แก้ไข และคุยงานได้ตามปกติ
                </p>
              )}

              {/* เครื่องมือทีมทำสื่อ (teal = เครื่องมือ ไม่ใช่การกระทำที่เปลี่ยนข้อมูล) */}
              <button
                type="button"
                onClick={handleCopyBrief}
                className={`shrink-0 sm:ml-auto h-11 px-3.5 text-[15px] ${TEAL_BTN}`}
              >
                <svg className="shrink-0 w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8.25 7.5V6a2.25 2.25 0 012.25-2.25h7.5A2.25 2.25 0 0120.25 6v9a2.25 2.25 0 01-2.25 2.25h-1.5M6 7.5h7.5a2.25 2.25 0 012.25 2.25V18a2.25 2.25 0 01-2.25 2.25H6A2.25 2.25 0 013.75 18V9.75A2.25 2.25 0 016 7.5z"
                  />
                </svg>
                {briefCopied ? "คัดลอกแล้ว ✓" : "คัดลอกบรีฟ"}
              </button>
            </div>

            <TaskComments
              task={task}
              commentText={commentText}
              setCommentText={setCommentText}
              sendComment={sendComment}
              sending={sendingComment}
            />

            <div className="space-y-2">
              <p className="text-[14px] text-[#64748b] th-text">
                {TYPE_META[task.type].label} · {metaText}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onEdit}
                  className="h-10 px-3.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  แก้ไข
                </button>
                <button
                  type="button"
                  onClick={onDelete}
                  className="h-10 px-3.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-300 text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  ลบ
                </button>
                <button
                  type="button"
                  onClick={collapseFromBottom}
                  className="ml-auto h-10 px-3 inline-flex items-center gap-1 rounded-lg bg-white/5 hover:bg-white/10 text-[#cbd5e1] text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  ย่อ
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 15.75l7.5-7.5 7.5 7.5" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ดูรูปเต็มจอ — TaskLightbox portal ออกไปที่ <body> เอง จึงไม่โดนการ์ดครอบ/ไม่จมใต้เมนู */}
      {lightboxIndex !== null && imageCount > 0 && (
        <TaskLightbox
          images={gallery}
          startIndex={Math.min(lightboxIndex, imageCount - 1)}
          label={`${task.code} ${task.title}`}
          onClose={closeLightbox}
        />
      )}
    </div>
  )
}

/** แถบความคืบหน้าอ่านอย่างเดียว — 3 ช่วงเท่ากัน เติมสีตามสถานะปัจจุบัน
 *  ขั้นที่ผ่านแล้วสีจาง · ขั้นปัจจุบันสีเข้ม+เรืองแสง · ขั้นที่ยังไม่ถึงเป็นสีเทา
 *  showLabels = โชว์ชื่อขั้นใต้แถบ (ตอนกาง) — ตอนย่อใช้แถบล้วนเพื่อประหยัดความสูงการ์ด
 *  สีทั้งหมดมาจาก STATUS_META ห้ามฮาร์ดโค้ด · ใช้ <span> ล้วนเพราะอยู่ใน <button> แถบบน */
function StatusTrack({
  status,
  showLabels,
  className = "",
}: {
  status: TaskStatus
  showLabels: boolean
  className?: string
}) {
  const idx = STATUS_ORDER.indexOf(status)
  const meta = STATUS_META[status]
  return (
    <span className={`flex items-start gap-1.5 w-full ${className}`}>
      {STATUS_ORDER.map((s, i) => {
        const passed = i < idx
        const current = i === idx
        return (
          <span key={s} className="flex-1 min-w-0">
            <span
              className={`block h-1.5 rounded-full transition-colors ${
                current ? `${meta.bar} ${meta.glow}` : passed ? meta.barSoft : "bg-[#2a2a3a]"
              }`}
            />
            {showLabels && (
              <span
                className={`block mt-1 text-[13px] leading-tight truncate ${
                  current ? `${meta.text} font-semibold` : passed ? "text-[#64748b]" : "text-[#475569]"
                }`}
              >
                {passed ? "✓ " : ""}
                {STATUS_META[s].label}
              </span>
            )}
          </span>
        )
      })}
    </span>
  )
}

/** เลขรายการในวงกลม — ใช้คู่กันสองฝั่ง: มุมรูป (ซ้าย) กับหัวกล่องรายละเอียด (ขวา) */
function NumBadge({ n }: { n: number }) {
  return (
    <span className="shrink-0 w-[22px] h-[22px] rounded-full bg-[#0e0e14] border border-white/25 text-[13px] leading-none font-semibold text-white tabular-nums flex items-center justify-center">
      {n}
    </span>
  )
}

/** ป้ายแต้ม/ราคาชุด — ม่วงเฉพาะ "ขายเป็นชุด" (สีจองไว้) นอกนั้นเป็นสีกลาง
 *  className ต้องกำหนดขนาดฟอนต์ + max-w เอง (ใช้หลายที่ ขนาดต่างกัน) */
function NoteChip({ text, bundle, className }: { text: string; bundle: boolean; className: string }) {
  return (
    <span
      className={`shrink-0 truncate leading-[22px] px-1.5 rounded font-semibold ${
        bundle ? "bg-violet-500/15 text-violet-300" : "bg-white/10 text-[#f1f5f9]"
      } ${className}`}
    >
      {text}
    </span>
  )
}

/** รูปย่อเต็มกรอบ — รูปเสียขึ้นคำว่า "รูปหาย" แทนไอคอนรูปแตก */
function ThumbImg({ src, alt = "" }: { src: string; alt?: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) {
    return (
      <span className="w-full h-full flex items-center justify-center text-[13px] text-[#64748b] whitespace-nowrap">
        รูปหาย
      </span>
    )
  }
  return (
    <img src={src} alt={alt} loading="lazy" className="w-full h-full object-cover" onError={() => setBroken(true)} />
  )
}

/** รูป 1 ช่องในตารางรูป (ตอนกาง) — รูปย่อ + ขนาดต้นฉบับ + ปุ่มโหลดของรูปนั้น */
function ImageCell({
  image,
  badge,
  onOpen,
}: {
  image: LightboxImage
  /** เลขรายการที่รูปนี้สังกัด — null = ใบงานมีรายการเดียว ไม่ต้องติดเลข */
  badge: number | null
  onOpen: () => void
}) {
  const [downloading, setDownloading] = useState(false)

  async function handleDownload() {
    if (downloading) return
    setDownloading(true)
    try {
      await downloadOne(image.url, image.filename)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`ดูรูปเต็มจอ: ${image.caption}`}
        className="relative block w-full aspect-square rounded-lg overflow-hidden bg-[#1e1e2e] border border-white/10 hover:border-white/40 transition-colors cursor-zoom-in"
      >
        <ThumbImg src={cldThumb(image.url, GRID_W)} />
        {badge !== null && (
          <span className="absolute top-1 left-1">
            <NumBadge n={badge} />
          </span>
        )}
      </button>
      {/* ช่องแคบ (3 คอลัมน์) — ให้ "ขนาดภาพ" กับ "ขนาดไฟล์" ตัดบรรทัดระหว่างกัน แทนการโดนตัดเป็น "330..." */}
      {image.meta && (
        <div className="mt-1 flex flex-wrap gap-x-1.5 text-[13px] leading-tight text-[#64748b]">
          {image.meta.split(" · ").map((part) => (
            <span key={part} className="whitespace-nowrap">
              {part}
            </span>
          ))}
        </div>
      )}
      <button
        type="button"
        disabled={downloading}
        onClick={handleDownload}
        className={`mt-1 w-full h-9 px-2 text-[14px] ${TEAL_BTN}`}
      >
        <DownloadIcon />
        <span className="truncate">{downloading ? "กำลังโหลด..." : "โหลดต้นฉบับ"}</span>
      </button>
    </div>
  )
}

/** ข้อความรายละเอียดตามที่พิมพ์มา — ตัดบรรทัดอัตโนมัติ สูงสุด 6 บรรทัด (สเป็กเจ้าของ) เกินนั้นเลื่อนอ่านในกล่อง
 *  scrollbar บางและจาง ไม่แย่งสายตา · ไม่ใส่ overscroll-contain: เลื่อนในกล่องจนสุดแล้วหน้าต้องเลื่อนต่อได้
 *  (มือถือ ถ้ากักไว้ นิ้วที่วางบนกล่องจะเลื่อนหน้าไม่ได้) */
function DetailText({ text }: { text: string }) {
  return (
    <p
      className="text-[15px] leading-[1.6] max-h-[9.6em] overflow-y-auto pr-1 text-[#e2e8f0] whitespace-pre-wrap th-text"
      style={{ scrollbarWidth: "thin", scrollbarColor: "#34344a transparent" }}
    >
      {text}
    </p>
  )
}

/** กล่องรายละเอียด 1 รายการ (ตอนกาง) — หัวกล่อง → สินค้า → ข้อความ · แสดงครบในชั้นเดียว */
function TaskItemBox({
  item,
  index,
  type,
  summary,
  showBadge,
  images,
  showItemDownload,
}: {
  item: TaskItem
  index: number
  type: TaskType
  summary: ItemSummary
  /** ใบงานมีหลายรายการ → ติดเลขให้ตรงกับเลขมุมรูปฝั่งซ้าย */
  showBadge: boolean
  /** รูปของรายการนี้ (ตัดมาจาก gallery ของใบงาน — มี filename พร้อมแล้ว) */
  images: LightboxImage[]
  showItemDownload: boolean
}) {
  const [itemDownload, setItemDownload] = useState<{ done: number; total: number } | null>(null)

  const detail = (item.detail || "").trim()
  const isBundle = item.products.length >= 2
  const totalPrice = item.products.reduce((sum, p) => sum + (p.price || 0), 0)
  // หมายเหตุแรกในชุด = ราคาชุด/แต้มของทั้งชุด → ยกไปโชว์ท้ายกรอบ ไม่โชว์ซ้ำในแถวสินค้า
  const bundleNoteIdx = isBundle ? item.products.findIndex((p) => p.note && p.note.trim()) : -1
  const bundleNote = bundleNoteIdx >= 0 ? item.products[bundleNoteIdx].note || "" : ""

  // สินค้าตัวเดียวที่พนักงานพิมพ์ชื่อเอง (ไม่มีรูป/รหัส/ราคา) และไม่ได้ตั้งชื่อรายการ
  // → ชื่อสินค้าคือชื่อรายการ ยกขึ้นเป็นหัวกล่องพร้อมป้ายแต้ม ไม่ต้องวาดแถวสินค้าซ้ำข้างล่าง
  const only = item.products.length === 1 ? item.products[0] : null
  const headingProduct =
    !summary.ownTitle && only && !only.image && !only.sku.trim() && !(only.price > 0) ? only : null
  const heading = summary.ownTitle || (headingProduct ? headingProduct.name.trim() : "")
  const headingNote = headingProduct && headingProduct.note ? headingProduct.note.trim() : ""
  const showProducts = item.products.length > 0 && !headingProduct

  async function handleDownloadItemImages() {
    if (itemDownload || images.length === 0) return
    setItemDownload({ done: 0, total: images.length })
    try {
      await downloadAll(images, (done, total) => setItemDownload({ done, total }))
    } finally {
      setItemDownload(null)
    }
  }

  return (
    <div className={`p-3 space-y-2.5 ${BOX}`}>
      {/* หัวกล่อง: เลขรายการ + ชื่อที่มีความหมาย
          ชื่ออัตโนมัติ ("รายการ 1") ไม่เอามาเป็นหัว — ใช้คำเรียกประเภทแบบจางแทน ให้ทุกกล่องมีหัวเหมือนกัน */}
      <div className="flex items-start gap-2 min-w-0">
        {showBadge && <NumBadge n={index + 1} />}
        {heading ? (
          <div className="flex-1 min-w-0 text-[17px] leading-[22px] font-medium text-white th-text">{heading}</div>
        ) : (
          <div className="flex-1 min-w-0 text-[14px] leading-[22px] font-medium text-[#94a3b8]">
            {TYPE_META[type].cardWord}
          </div>
        )}
        {headingNote && (
          <NoteChip text={fmtNote(headingNote, type)} bundle={false} className="text-[14px] max-w-[50%]" />
        )}
      </div>

      {showProducts &&
        (isBundle ? (
          <div className="border border-violet-500/25 border-l-2 border-l-violet-500/60 rounded-lg p-2.5">
            <span className="inline-block bg-violet-500/15 text-violet-300 text-[13px] px-1.5 py-0.5 rounded whitespace-nowrap mb-2">
              ขายเป็นชุด · {item.products.length} ชิ้น
            </span>
            <div className="space-y-1.5">
              {item.products.map((p, pi) => (
                <div key={pi} className="flex items-center gap-1.5">
                  <ProductRow product={p} type={type} showNote={pi !== bundleNoteIdx} />
                  {pi < item.products.length - 1 && (
                    <span className="shrink-0 w-6 h-6 rounded-full bg-white/5 text-[#94a3b8] text-[14px] flex items-center justify-center">
                      ＋
                    </span>
                  )}
                </div>
              ))}
            </div>
            {/* หมายเหตุเป็นข้อความอิสระที่พนักงานพิมพ์เอง ("ราคาชุด 1,290" / "ใช้ 150 แต้ม")
                → แสดงตามที่พิมพ์มา ห้ามเดาว่าเป็นราคาแล้วแปลงเป็น ฿ (ดู fmtNote) */}
            {(bundleNote || totalPrice > 0) && (
              <div className="mt-2 pt-2 border-t border-white/5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                {bundleNote && (
                  <span className="text-[15px] font-semibold text-violet-300 th-text">{fmtNote(bundleNote, type)}</span>
                )}
                {totalPrice > 0 && (
                  <span className="text-[14px] text-[#94a3b8] whitespace-nowrap">ราคาปกติรวม {fmtBaht(totalPrice)}</span>
                )}
              </div>
            )}
          </div>
        ) : (
          <ProductRow product={item.products[0]} type={type} showNote />
        ))}

      {detail && <DetailText text={detail} />}

      {!heading && !showProducts && !detail && (
        <p className="text-[14px] text-[#64748b]">
          {images.length > 0 ? `ไม่มีข้อความ — แนบรูปไว้ ${images.length} รูป` : "ยังไม่ได้ใส่รายละเอียด"}
        </p>
      )}

      {showItemDownload && (
        <button
          type="button"
          disabled={!!itemDownload}
          onClick={handleDownloadItemImages}
          className={`h-9 px-2.5 text-[14px] ${TEAL_BTN}`}
        >
          <DownloadIcon />
          {itemDownload
            ? `กำลังโหลด ${Math.min(itemDownload.done + 1, itemDownload.total)}/${itemDownload.total}...`
            : `โหลดรูปของรายการนี้ (${images.length})`}
        </button>
      )}
    </div>
  )
}

/** แถวสินค้า 1 ชิ้น — รูป 48×48 + ชื่อ + รหัส · ราคา + ป้ายหมายเหตุ (แต้ม/ราคาพิเศษ) */
function ProductRow({
  product,
  type,
  showNote,
}: {
  product: TaskProductRef
  type: TaskType
  showNote: boolean
}) {
  const [imgError, setImgError] = useState(false)
  // สินค้านอกระบบ (พนักงานพิมพ์ชื่อเอง) ไม่มีรูป/SKU/ราคา — อย่าวาดกรอบเปล่าหรือ "· ฿0"
  // ค้างไว้ เพราะดูเหมือนรูปโหลดไม่ขึ้น ทั้งที่ต้นฉบับจริงอยู่ในรูปแนบแล้ว
  // (กฎเดียวกับ formatTaskBrief)
  const showThumb = Boolean(product.image) && !imgError
  const metaParts = [product.sku.trim(), product.price > 0 ? fmtBaht(product.price) : ""].filter(Boolean)
  const note = showNote && product.note ? product.note.trim() : ""

  return (
    <div className="flex items-center gap-2 flex-1 min-w-0">
      {showThumb && (
        <img
          src={cldThumb(product.image, 120)}
          alt=""
          className="w-12 h-12 rounded object-cover bg-[#1e1e2e] border border-white/10 shrink-0"
          onError={() => setImgError(true)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[15px] leading-snug text-white th-text">{product.name}</div>
        {metaParts.length > 0 && (
          <div className="text-[13px] text-[#64748b] truncate">{metaParts.join(" · ")}</div>
        )}
        {note && (
          <div className="mt-1 flex min-w-0">
            <NoteChip text={fmtNote(note, type)} bundle={false} className="text-[14px] max-w-full" />
          </div>
        )}
      </div>
    </div>
  )
}

/** คุยงาน — list คอมเมนต์ + ช่องพิมพ์ */
function TaskComments({
  task,
  commentText,
  setCommentText,
  sendComment,
  sending,
}: {
  task: Task
  commentText: string
  setCommentText: (v: string) => void
  sendComment: () => void
  sending: boolean
}) {
  return (
    <div>
      <div className="text-[15px] font-medium text-white mb-2">คุยงาน ({task.comments.length})</div>
      {task.comments.length > 0 && (
        <div className="space-y-2 mb-2 max-h-64 overflow-y-auto">
          {task.comments.map((c) => (
            <div key={c.id} className="bg-[#1a1a28] rounded-lg px-2.5 py-2">
              <div className="flex items-center gap-2 mb-0.5 min-w-0">
                <span className="text-[14px] font-medium text-white truncate">{c.authorName}</span>
                <span className="text-[13px] text-[#64748b] shrink-0 whitespace-nowrap">{relativeThai(c.createdAt)}</span>
              </div>
              <p className="text-[15px] text-[#cbd5e1] whitespace-pre-wrap th-text">{c.text}</p>
            </div>
          ))}
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          value={commentText}
          onChange={(e) => setCommentText(e.target.value)}
          placeholder="พิมพ์ถึงกันตรงนี้..."
          rows={2}
          className="flex-1 min-w-0 px-3 py-2 bg-[#1e1e2e] border border-[#2a2a3a] rounded-lg text-[#f1f5f9] placeholder-[#64748b] text-base focus:border-[#94a3b8] outline-none resize-none"
        />
        <button
          type="button"
          disabled={sending || !commentText.trim()}
          onClick={sendComment}
          className="shrink-0 h-11 md:h-10 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-[15px] font-medium transition-colors cursor-pointer whitespace-nowrap"
        >
          ส่ง
        </button>
      </div>
    </div>
  )
}
