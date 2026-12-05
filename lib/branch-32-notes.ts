import { redis } from "@/lib/blob-store"
import { branchDevStore, receiptChannel, ReceiptError } from "./branch-32"
import type { DeskNote } from "./branch-32-note-types"
import type { BranchPhoto } from "./branch-32-types"

const notesKey = "branch-32:desk-notes:v1"
const dev = globalThis as typeof globalThis & { branch32DeskNotes?: Map<string, DeskNote> }
const local = dev.branch32DeskNotes ??= new Map<string, DeskNote>()

function requireStore() {
  if (!redis && process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบจัดเก็บโน้ตยังไม่พร้อม")
}

function conflict() {
  return new ReceiptError(409, "โน้ตใบนี้มีการเปลี่ยนแปลง กรุณาเปิดข้อมูลล่าสุดก่อนบันทึก")
}

export async function listDeskNotes() {
  requireStore()
  const notes = redis ? Object.values(await redis.hgetall<Record<string, DeskNote>>(notesKey) ?? {}) : [...local.values()]
  return notes.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function readDeskNote(id: string) {
  requireStore()
  return redis ? redis.hget<DeskNote>(notesKey, id) : local.get(id) ?? null
}

const writeDeskNote = `
local prior = redis.call('HGET', KEYS[1], ARGV[1])
if prior then
  if cjson.decode(prior).updatedAt ~= ARGV[2] then return 0 end
elseif ARGV[2] ~= '' then
  return 0
end
if ARGV[3] == '' then
  redis.call('HDEL', KEYS[1], ARGV[1])
else
  redis.call('HSET', KEYS[1], ARGV[1], ARGV[3])
end
redis.pcall('PUBLISH', ARGV[4], 'notes')
return 1
`

async function commitNote(id: string, expected: string | null, note: DeskNote | null) {
  if (redis) {
    const written = await redis.eval(writeDeskNote, [notesKey], [
      id, expected ?? "", note ? JSON.stringify(note) : "", receiptChannel,
    ])
    if (written !== 1) throw conflict()
    return
  }
  if ((local.get(id)?.updatedAt ?? null) !== expected) throw conflict()
  if (note) local.set(id, note)
  else local.delete(id)
  branchDevStore.events.emit("notes")
}

export async function saveDeskNote(
  id: string, title: string, text: string, expected: string | null, attachment?: BranchPhoto | null,
) {
  const prior = await readDeskNote(id)
  const photo = attachment === undefined ? prior?.photo : attachment ?? undefined
  if (prior?.title === title && prior.text === text &&
      prior.photo?.imageId === photo?.imageId && prior.photo?.version === photo?.version) return prior
  if ((prior?.updatedAt ?? null) !== expected) throw conflict()
  const updatedAt = new Date(Math.max(Date.now(), prior ? Date.parse(prior.updatedAt) + 1 : 0)).toISOString()
  const note: DeskNote = { id, title, text, photo, createdAt: prior?.createdAt ?? updatedAt, updatedAt }
  await commitNote(id, expected, note)
  return note
}

export async function removeDeskNote(id: string, expected: string) {
  const prior = await readDeskNote(id)
  if (!prior) return
  if (prior.updatedAt !== expected) throw conflict()
  await commitNote(id, expected, null)
}
