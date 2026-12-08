import { createHash, randomBytes } from "node:crypto"
import { redis } from "@/lib/blob-store"
import { ReceiptError } from "@/lib/branch-32"
import { mirrorSessionMs } from "./branch-32-mirror-types"

type Session = {
  revision: string
  round: string
  owner: string
  codeHash: string | null
  expiresAt: number
  viewerHash: string | null
  offer: string | null
  answer: string | null
}

type Binding = { owner: string; viewerHash: string }
const dev = globalThis as typeof globalThis & {
  branch32MirrorSessions?: Map<string, Session>
  branch32MirrorBindings?: Map<string, Binding>
}
const local = dev.branch32MirrorSessions ??= new Map<string, Session>()
const bindings = dev.branch32MirrorBindings ??= new Map<string, Binding>()
const sessionKey = (id: string) => "branch-32:mirror:v1:" + id
const bindingKey = (id: string) => "branch-32:mirror:binding:" + id
const token = (bytes: number) => randomBytes(bytes).toString("hex")
const hash = (value: string) => createHash("sha256").update(value).digest("hex")

async function startRound(id: string, owner: string, codeHash: string | null, viewerHash: string | null) {
  if (!redis && process.env.VERCEL === "1") throw new ReceiptError(503, "ระบบจับคู่จอยังไม่พร้อม")
  const round = token(16)
  const expiresAt = Date.now() + mirrorSessionMs
  const session: Session = {
    revision: token(12), round, owner, codeHash, expiresAt, viewerHash, offer: null, answer: null,
  }
  if (redis) {
    await redis.set(sessionKey(id), session, { px: mirrorSessionMs })
  } else {
    for (const [key, saved] of local) if (saved.expiresAt <= Date.now()) local.delete(key)
    local.set(id, session)
  }
  return { id, round, expiresAt }
}

export async function createMirrorSession(owner: string) {
  const code = token(24)
  return { ...await startRound(token(16), owner, hash(code), null), code }
}

async function getBinding(id: string) {
  return redis ? await redis.get<Binding>(bindingKey(id)) : bindings.get(id)
}

export async function resumeMirrorSession(id: string, owner: string) {
  const binding = await getBinding(id)
  if (!binding) throw new ReceiptError(404, "ไม่พบจอเดิม ให้เพิ่มจอจากเครื่องคิดเงิน")
  requireOwner(binding, owner)
  return startRound(id, owner, null, binding.viewerHash)
}

const replaceSession = `
local raw = redis.call('GET', KEYS[1])
local ttl = redis.call('PTTL', KEYS[1])
if not raw or ttl <= 0 or cjson.decode(raw).revision ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'PX', ttl)
return 1
`

async function findSession(id: string) {
  const session = redis ? await redis.get<Session>(sessionKey(id)) : local.get(id)
  return session && session.expiresAt > Date.now() ? session : null
}

async function updateSession(id: string, update: (session: Session) => Partial<Session> | null) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const session = await requireSession(id)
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

async function requireSession(id: string, round?: string) {
  const session = await findSession(id)
  if (!session) throw new ReceiptError(404, "รอบเชื่อมต่อหมดอายุแล้ว")
  if (round !== undefined) requireRound(session, round)
  return session
}

function requireRound(session: Session, round: string) {
  if (session.round !== round) throw new ReceiptError(409, "รอบเชื่อมจอเปลี่ยนแล้ว")
}

function requireOwner(session: Pick<Session, "owner">, owner: string) {
  if (session.owner !== owner) throw new ReceiptError(403, "บัญชีนี้จัดการรอบจับคู่ไม่ได้")
}

function requireViewer(session: Pick<Session, "viewerHash">, viewer: string) {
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

export async function readMirrorHost(id: string, owner: string, round: string) {
  const session = await requireSession(id, round)
  requireOwner(session, owner)
  return { claimed: !!session.viewerHash, answer: session.answer }
}

export async function setMirrorOffer(id: string, owner: string, round: string, offer: string) {
  await updateSession(id, (session) => {
    requireOwner(session, owner)
    requireRound(session, round)
    if (!session.viewerHash) throw new ReceiptError(409, "ยังไม่มีจอที่ขอเชื่อมต่อ")
    if (session.offer && session.offer !== offer) throw new ReceiptError(409, "รอบจับคู่เริ่มไปแล้ว")
    return session.offer ? null : { offer }
  })
}

export async function readMirrorViewer(id: string, viewer: string, remembered: boolean) {
  if (remembered) {
    const binding = await getBinding(id)
    if (!binding) throw new ReceiptError(404, "จอนี้ถูกเปลี่ยนแล้ว ให้สแกน QR จากเครื่องคิดเงิน")
    requireViewer(binding, viewer)
  }
  const session = remembered ? await findSession(id) : await requireSession(id)
  if (session) requireViewer(session, viewer)
  const offer = session && !session.answer ? session.offer : null
  return { offer, round: offer ? session?.round ?? null : null, remembered }
}

export async function setMirrorAnswer(id: string, viewer: string, round: string, answer: string) {
  await updateSession(id, (session) => {
    requireViewer(session, viewer)
    requireRound(session, round)
    if (!session.offer || (session.answer && session.answer !== answer)) throw new ReceiptError(409, "รอบจับคู่เปลี่ยนแล้ว")
    return session.answer ? null : { answer }
  })
}

export async function rememberMirrorSession(id: string, owner: string, round: string, previousId?: string) {
  const session = await requireSession(id, round)
  requireOwner(session, owner)
  if (!session.codeHash || !session.viewerHash || !session.answer) throw new ReceiptError(409, "จอยังเชื่อมต่อไม่สำเร็จ")
  const binding: Binding = { owner, viewerHash: session.viewerHash }
  if (redis) await redis.set(bindingKey(id), binding)
  else bindings.set(id, binding)
  if (previousId && previousId !== id && (await getBinding(previousId))?.owner === owner) {
    if (redis) await redis.del(bindingKey(previousId))
    else bindings.delete(previousId)
  }
}

export async function closeMirrorSession(id: string, owner: string, round: string) {
  const session = await requireSession(id, round)
  requireOwner(session, owner)
  if (redis) {
    await redis.eval(`
      local raw = redis.call('GET', KEYS[1])
      if raw and cjson.decode(raw).round == ARGV[1] then redis.call('DEL', KEYS[1]) end
      return 0
    `, [sessionKey(id)], [round])
  } else if (local.get(id)?.round === round) local.delete(id)
}
