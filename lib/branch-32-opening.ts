import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto"
import { redis } from "@/lib/blob-store"
import { branchDevStore, receiptChannel, ReceiptError } from "./branch-32"
import type { OpeningColor, OpeningState } from "./branch-32-opening-types"

type OpeningTask = { id: string; label: string }
type PrivateFields = { username: string; secret: string }
type ImportantNote = OpeningState["notes"][number] & { encrypted: string }

const prefix = "branch-32:opening:v1"
const tasksKey = `${prefix}:tasks`
const orderKey = `${prefix}:order`
const notesKey = `${prefix}:notes`
const progressKey = (day: string) => `${prefix}:day:${day}`

const starterTasks: OpeningTask[] = [
  { id: "224f322d-cbde-421d-bda5-365a15d5ab1a", label: "เปิดไฟและป้ายหน้าร้าน" },
  { id: "faeccfd1-cd0a-4d7d-b52c-81bbbf5d28cb", label: "เตรียมจุดรับชำระและเงินทอน" },
  { id: "e51dd974-632f-425f-9679-610c5179068a", label: "ตรวจความพร้อมพื้นที่ขาย" },
]

const globals = globalThis as typeof globalThis & {
  branch32OpeningDev?: {
    tasks: Map<string, OpeningTask | false>
    order: string[]
    notes: Map<string, ImportantNote>
    day: string
    progress: Set<string>
    key: Buffer
  }
}
const local: NonNullable<typeof globals.branch32OpeningDev> = globals.branch32OpeningDev ??= {
  tasks: new Map(), order: [], notes: new Map(), day: "", progress: new Set(), key: randomBytes(32),
}

const bangkokDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Bangkok", dateStyle: "short" })

export function openingTime(now = new Date()) {
  const day = bangkokDay.format(now)
  const start = Date.parse(`${day}T00:00:00+07:00`)
  const opens = start + 8 * 60 * 60 * 1000
  return {
    day,
    resetAt: new Date(start + 24 * 60 * 60 * 1000).toISOString(),
    opensAt: new Date(opens).toISOString(),
    open: now.getTime() >= opens,
  }
}

function checkStorage() {
  if (!redis && process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบเปิดร้านยังไม่พร้อม")
}

function localProgress(day: string) {
  if (local.day !== day) {
    local.day = day
    local.progress.clear()
  }
  return local.progress
}

function setTasks(changes: Record<string, OpeningTask | false>) {
  const tasks = new Map(starterTasks.map(task => [task.id, task]))
  for (const [id, task] of Object.entries(changes)) {
    if (task) tasks.set(id, task)
    else tasks.delete(id)
  }
  return tasks
}

async function readTasks() {
  const changes = redis
    ? await redis.hgetall<Record<string, OpeningTask | false>>(tasksKey)
    : Object.fromEntries(local.tasks)
  return setTasks(changes ?? {})
}

export async function readOpening() {
  checkStorage()
  const time = openingTime()
  const [tasks, order, notes, checked] = await Promise.all([
    readTasks(),
    redis ? redis.get<string[]>(orderKey) : local.order,
    redis ? redis.hgetall<Record<string, ImportantNote>>(notesKey) : Object.fromEntries(local.notes),
    redis
      ? redis.hgetall<Record<string, boolean>>(progressKey(time.day))
      : Object.fromEntries(Array.from(localProgress(time.day), id => [id, true])),
  ])
  const sorted: OpeningTask[] = []
  for (const id of order ?? []) {
    const task = tasks.get(id)
    if (task) {
      sorted.push(task)
      tasks.delete(id)
    }
  }
  sorted.push(...tasks.values())
  const result: OpeningState = {
    ...time,
    items: sorted.map(task => ({ ...task, done: checked?.[task.id] === true })),
    notes: Object.values(notes ?? {}).map(({ id, title, color }) => ({ id, title, color })),
  }
  return result
}

async function announceOpening() {
  if (redis) await redis.publish(receiptChannel, "opening").catch(() => {})
  else branchDevStore.events.emit("opening")
}

export async function checkOpeningTask(id: string, day: string, done: boolean) {
  checkStorage()
  const time = openingTime()
  if (day !== time.day) throw new ReceiptError(409, "เริ่มวันใหม่แล้ว กรุณาโหลดเช็กลิสต์อีกครั้ง")
  if (!time.open) throw new ReceiptError(409, "เริ่มเช็กลิสต์ได้เวลา 08:00 น.")
  if (!(await readTasks()).has(id)) throw new ReceiptError(404, "ไม่พบรายการนี้")
  if (redis) {
    const key = progressKey(day)
    await redis.multi().hset(key, { [id]: done }).expire(key, 2 * 24 * 60 * 60).exec()
  } else if (done) localProgress(day).add(id)
  else localProgress(day).delete(id)
  await announceOpening()
}

export async function saveOpeningTask(id: string, task: OpeningTask | false) {
  checkStorage()
  if (redis) await redis.hset(tasksKey, { [id]: task })
  else local.tasks.set(id, task)
  await announceOpening()
}

export async function reorderOpeningTasks(ids: string[]) {
  checkStorage()
  const tasks = await readTasks()
  if (ids.length !== tasks.size || new Set(ids).size !== tasks.size || ids.some(id => !tasks.has(id))) {
    throw new ReceiptError(409, "รายการเช็กลิสต์เปลี่ยนแล้ว กรุณาลากจัดลำดับอีกครั้ง")
  }
  if (redis) await redis.set(orderKey, ids)
  else local.order = ids
  await announceOpening()
}

function notesKeyMaterial() {
  const config = process.env.CLOUDINARY_URL
  const secret = config ? new URL(config).password : ""
  if (secret) {
    return Buffer.from(hkdfSync("sha256", secret, "31panich", "32panich important notes v1", 32))
  }
  if (redis || process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบเข้ารหัสโน้ตยังไม่พร้อม")
  return local.key
}

function encryptNote(id: string, value: PrivateFields) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", notesKeyMaterial(), iv)
  cipher.setAAD(Buffer.from(id))
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64url")
}

export async function revealOpeningNote(id: string): Promise<PrivateFields> {
  checkStorage()
  const note = redis ? await redis.hget<ImportantNote>(notesKey, id) : local.notes.get(id)
  if (!note) throw new ReceiptError(404, "ไม่พบโน้ตนี้")
  const data = Buffer.from(note.encrypted, "base64url")
  const decipher = createDecipheriv("aes-256-gcm", notesKeyMaterial(), data.subarray(0, 12))
  decipher.setAAD(Buffer.from(id))
  decipher.setAuthTag(data.subarray(12, 28))
  return JSON.parse(Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8")) as PrivateFields
}

export async function saveOpeningNote(id: string, title: string, color: OpeningColor, value: PrivateFields) {
  checkStorage()
  const note: ImportantNote = { id, title, color, encrypted: encryptNote(id, value) }
  if (redis) await redis.hset(notesKey, { [id]: note })
  else local.notes.set(id, note)
  await announceOpening()
}

export async function removeOpeningNote(id: string) {
  checkStorage()
  if (redis) await redis.hdel(notesKey, id)
  else local.notes.delete(id)
  await announceOpening()
}
