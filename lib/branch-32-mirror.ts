import { createHash, randomBytes } from "node:crypto"
import { redis } from "@/lib/blob-store"
import { ReceiptError } from "@/lib/branch-32"
import { mirrorSessionMs } from "./branch-32-mirror-types"

type Session = {
  revision: string
  owner: string
  codeHash: string
  expiresAt: number
  viewerHash: string | null
  offer: string | null
  answer: string | null
}

const dev = globalThis as typeof globalThis & { branch32MirrorSessions?: Map<string, Session> }
const local = dev.branch32MirrorSessions ??= new Map<string, Session>()
const sessionKey = (id: string) => "branch-32:mirror:v1:" + id
const token = (bytes: number) => randomBytes(bytes).toString("hex")
const hash = (value: string) => createHash("sha256").update(value).digest("hex")

export async function createMirrorSession(owner: string) {
  if (!redis && process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบจับคู่จอยังไม่พร้อม")
  const id = token(16)
  const code = token(24)
  const expiresAt = Date.now() + mirrorSessionMs
  const session: Session = {
    revision: token(12), owner, codeHash: hash(code), expiresAt, viewerHash: null, offer: null, answer: null,
  }
  if (redis) {
    await redis.set(sessionKey(id), session, { px: mirrorSessionMs })
  } else {
    for (const [key, saved] of local) if (saved.expiresAt <= Date.now()) local.delete(key)
    local.set(id, session)
  }
  return { id, code, expiresAt }
}

const replaceSession = `
local raw = redis.call('GET', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if not raw or ttl <= 0 or cjson.decode(raw).revision ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ttl)
return 1
`

async function getSession(id: string) {
  const session = redis ? await redis.get<Session>(sessionKey(id)) : local.get(id)
  if (!session || session.expiresAt <= Date.now()) throw new ReceiptError(404, "QR หมดอายุแล้ว ให้เพิ่มจอจากเครื่องคิดเงินอีกครั้ง")
  return session
}

async function updateSession(id: string, update: (session: Session) => Partial<Session> | null) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const session = await getSession(id)
    const change = update(session)
    if (!change) return
    const next = { ...session, ...change, revision: token(12) }
    if (redis) {
      const written = await redis.eval(replaceSession, [sessionKey(id)], [session.revision, JSON.stringify(next)])
      if (written === 1) return
    } else if (local.get(id) === session) {
      local.set(id, next)
      return
    }
  }
  throw new ReceiptError(409, "สถานะการจับคู่เปลี่ยน กรุณาลองใหม่")
}

function requireOwner(session: Session, owner: string) {
  if (session.owner !== owner) throw new ReceiptError(403, "บัญชีนี้จัดการรอบจับคู่ไม่ได้")
}

function requireViewer(session: Session, viewer: string) {
  if (session.viewerHash !== hash(viewer)) throw new ReceiptError(403, "จอนี้ไม่มีสิทธิ์เข้าร่วมรอบจับคู่")
}

export async function claimMirrorSession(id: string, code: string, viewer: string) {
  const viewerHash = hash(viewer)
  await updateSession(id, (session) => {
    if (session.codeHash !== hash(code)) throw new ReceiptError(403, "QR นี้ใช้จับคู่ไม่ได้")
    if (session.viewerHash && session.viewerHash !== viewerHash) throw new ReceiptError(409, "QR นี้มีจอใช้งานแล้ว")
    return session.viewerHash ? null : { viewerHash }
  })
}

export async function readMirrorHost(id: string, owner: string) {
  const session = await getSession(id)
  requireOwner(session, owner)
  return { claimed: !!session.viewerHash, answer: session.answer }
}

export async function setMirrorOffer(id: string, owner: string, offer: string) {
  await updateSession(id, (session) => {
    requireOwner(session, owner)
    if (!session.viewerHash) throw new ReceiptError(409, "ยังไม่มีจอที่ขอเชื่อมต่อ")
    if (session.offer && session.offer !== offer) throw new ReceiptError(409, "รอบจับคู่เริ่มไปแล้ว")
    return session.offer ? null : { offer }
  })
}

export async function readMirrorViewer(id: string, viewer: string) {
  const session = await getSession(id)
  requireViewer(session, viewer)
  return { offer: session.offer }
}

export async function setMirrorAnswer(id: string, viewer: string, answer: string) {
  await updateSession(id, (session) => {
    requireViewer(session, viewer)
    if (!session.offer || (session.answer && session.answer !== answer)) throw new ReceiptError(409, "รอบจับคู่เปลี่ยนแล้ว")
    return session.answer ? null : { answer }
  })
}

export async function closeMirrorSession(id: string, owner: string) {
  const session = await getSession(id)
  requireOwner(session, owner)
  if (redis) await redis.del(sessionKey(id))
  else local.delete(id)
}
