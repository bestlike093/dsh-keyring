/**
 * dsh-keyring — 宿主半（Host half）
 *
 * 给 DeepSeek Harness 的本机钥匙环：
 *   1. 加密库（scrypt + AES-256-GCM）读写，数据只落在 <DSH_HOME>/plugin-data/dsh-keyring/
 *   2. 一组 keyring_* 工具，Agent 默认只看 secret:// 引用
 *   3. /dsh-keyring/* 路由，给设置页卡片解锁、增删改、确认取用
 *
 * 只依赖 Node 内置模块；核心加密逻辑复用 Cyrene 版同款 .cjs，零改动。
 */

import { createRequire } from 'node:module'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'

const require = createRequire(import.meta.url)
const store = require('./core/crypto-store.cjs')
const entriesLib = require('./core/entries.cjs')
const totpLib = require('./core/totp.cjs')
const helloLib = require('./core/windows-hello.cjs')
const guardLib = require('./core/guard.cjs')
const QR_SCRIPT = require.resolve('./core/jsQR.js')

export const name = 'dsh-keyring'
export const inject = ['tools', 'webServer']

const ROUTE_PREFIX = '/dsh-keyring'
const MIN_PASSWORD_LENGTH = 12
const DEFAULT_AUTO_LOCK_MINUTES = 5
const MAX_PENDING = 20
const MAX_AUDIT = 200

function resolveDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'plugin-data', 'dsh-keyring')
}

const DIR = resolveDir()
const VAULT_FILE = path.join(DIR, 'vault.json')
const CONFIG_FILE = path.join(DIR, 'config.json')
const AUDIT_FILE = path.join(DIR, 'audit.json')

const session = {
  dek: null,
  unlockedAt: 0,
  lastUsed: 0,
  entries: [],
  sessionAllowed: new Set(),
}
const pending = []
const tokens = new Map()
let config = {
  autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
}
let loaded = false

/* ------------------------------ 基础工具 ------------------------------ */

function messageOf(error) {
  return String(error && error.message ? error.message : error)
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function ensureDir() {
  await fs.mkdir(DIR, { recursive: true })
}

async function readJson(file, fallback) {
  try {
    const raw = await fs.readFile(file, 'utf8')
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

async function writeJson(file, value) {
  await ensureDir()
  const tmp = file + '.tmp'
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(tmp, file)
}

async function loadConfig() {
  const raw = await readJson(CONFIG_FILE, null)
  if (isRecord(raw)) {
    config = {
      autoLockMinutes: Number.isFinite(Number(raw.autoLockMinutes))
        ? Math.max(0, Math.min(120, Number(raw.autoLockMinutes)))
        : DEFAULT_AUTO_LOCK_MINUTES,
    }
  }
  loaded = true
}

async function saveConfig() {
  await writeJson(CONFIG_FILE, config)
}

async function audit(action, detail) {
  const row = {
    at: new Date().toISOString(),
    action: String(action || ''),
    detail: String(detail || '').slice(0, 300),
  }
  const list = await readJson(AUDIT_FILE, [])
  const next = Array.isArray(list) ? list : []
  next.unshift(row)
  try {
    await writeJson(AUDIT_FILE, next.slice(0, MAX_AUDIT))
  } catch {
    /* 审计写失败不影响主流程 */
  }
}

async function readVaultFile() {
  try {
    const raw = await fs.readFile(VAULT_FILE, 'utf8')
    return JSON.parse(raw)
  } catch {
    return null
  }
}

function vaultExists() {
  return fs
    .access(VAULT_FILE)
    .then(() => true)
    .catch(() => false)
}

/* ------------------------------ 锁定状态 ------------------------------ */

function locked() {
  return !session.dek
}

function touch() {
  session.lastUsed = Date.now()
}

function lock(reason) {
  session.dek = null
  session.unlockedAt = 0
  session.lastUsed = 0
  session.entries = []
  session.sessionAllowed.clear()
  tokens.clear()
  while (pending.length > 0) pending.pop()
  if (reason) void audit('lock', reason)
}

function maybeAutoLock() {
  if (locked()) return
  const minutes = Number(config.autoLockMinutes)
  if (!Number.isFinite(minutes) || minutes <= 0) return
  if (Date.now() - session.lastUsed > minutes * 60_000) lock('auto')
}

function requireUnlocked() {
  maybeAutoLock()
  if (locked()) throw new Error('钥匙环已锁定，请先在 dsh 设置页解锁')
  touch()
}

/* ------------------------------ 解锁 / 建库 ------------------------------ */

async function readGuardState() {
  const file = await readVaultFile()
  return file ? guardLib.status(file.guard) : null
}

async function writeGuard(file, nextGuard) {
  file.guard = nextGuard
  await writeJson(VAULT_FILE, file)
}

/** 解锁前先扣一次配额；锁定中直接抛错。 */
async function beginUnlockAttempt() {
  const file = await readVaultFile()
  if (!file) throw new Error('还没有建库，请先在设置页创建钥匙环')
  const attempt = guardLib.beginAttempt(file.guard)
  await writeGuard(file, attempt.guard)
  if (!attempt.ok) {
    const wait = guardLib.describeWait(attempt.waitMs)
    throw new Error(`尝试次数用完了，请 ${wait}后再试（当前第 ${attempt.stage + 1} 档：${attempt.stageLabel}）`)
  }
  return { file, attempt }
}

async function recordUnlockSuccess() {
  const file = await readVaultFile()
  if (!file) return
  const next = guardLib.recordSuccess(file.guard)
  await writeGuard(file, next.guard)
}

async function recordHelloFailure() {
  const file = await readVaultFile()
  if (!file) return null
  const next = guardLib.recordHelloFailure(file.guard)
  await writeGuard(file, next.guard)
  return next
}

async function guardSummary() {
  const state = await readGuardState()
  if (!state) {
    return {
      stage: 0,
      stageLabel: '1 小时',
      limit: guardLib.LIMIT_PER_STAGE,
      remaining: guardLib.LIMIT_PER_STAGE,
      locked: false,
      waitMs: 0,
      waitText: '',
      retryAt: 0,
      tamper: 0,
      helloFails: 0,
    }
  }
  return {
    stage: state.stage,
    stageLabel: state.stageLabel,
    limit: state.limit,
    remaining: state.remaining,
    locked: state.locked,
    waitMs: state.waitMs,
    waitText: state.locked ? guardLib.describeWait(state.waitMs) : '',
    retryAt: state.retryAt,
    tamper: state.tamper,
    helloFails: state.helloFails,
  }
}

async function unlock(password) {
  const { file } = await beginUnlockAttempt()
  try {
    const opened = store.unlockVault(file, String(password || ''))
    session.dek = opened.dek
    session.entries = opened.entries
    session.unlockedAt = Date.now()
    session.lastUsed = Date.now()
    session.sessionAllowed.clear()
    await recordUnlockSuccess()
    void audit('unlock', 'password')
    return { entries: session.entries.length }
  } catch (error) {
    // 配额在 beginUnlockAttempt 里已经扣过，这里只记录，不重复计数
    void audit('unlock-failed', messageOf(error))
    throw error
  }
}

async function unlockWithHello() {
  const file = await readVaultFile()
  if (!file) throw new Error('还没有建库，请先在设置页创建钥匙环')
  if (!file.helloWrap) throw new Error('这个库还没启用 Windows Hello 解锁')

  const guardState = guardLib.status(file.guard)
  if (guardState.locked) {
    throw new Error(`尝试次数用完了，请 ${guardLib.describeWait(guardState.waitMs)}后再试（当前第 ${guardState.stage + 1} 档：${guardState.stageLabel}）`)
  }
  // 把时钟观察 / 窗口推进写回，拨钟换不来新的次数
  await writeGuard(file, guardState.guard)

  const available = await helloLib.helloAvailability()
  if (!available.ok) {
    throw new Error('这台设备用不了 Windows Hello：' + (available.text || ''))
  }

  const verify = await helloLib.helloVerify('解锁钥匙环')
  if (!verify.ok) {
    const next = await recordHelloFailure()
    void audit('unlock-failed', verify.text || verify.code || 'hello')
    const extra = next && next.locked
      ? `；已进入第 ${next.stage + 1} 档（${next.stageLabel}），请 ${guardLib.describeWait(next.waitMs)}后再试`
      : ''
    throw new Error((verify.text || 'Windows Hello 没有通过') + extra)
  }

  const dekB64 = await helloLib.dpapiUnprotect(file.helloWrap)
  const opened = store.openWithDek(file, Buffer.from(String(dekB64), 'base64'))
  session.dek = opened.dek
  session.entries = opened.entries
  session.unlockedAt = Date.now()
  session.lastUsed = Date.now()
  session.sessionAllowed.clear()
  await recordUnlockSuccess()
  void audit('unlock', 'hello')
  return { entries: session.entries.length }
}

async function createVault(password) {
  const pass = String(password || '')
  if (pass.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`主密码至少 ${MIN_PASSWORD_LENGTH} 位`)
  }
  const existing = await readVaultFile()
  if (existing) throw new Error('钥匙环已经存在，不能重复创建')
  const created = store.createVault(pass, [], { guard: guardLib.DEFAULT_GUARD })
  await writeJson(VAULT_FILE, created.file)
  session.dek = created.dek
  session.entries = []
  session.unlockedAt = Date.now()
  session.lastUsed = Date.now()
  session.sessionAllowed.clear()
  void audit('create', 'vault')
  return { entries: 0 }
}

async function persist() {
  if (locked()) throw new Error('钥匙环已锁定')
  const current = await readVaultFile()
  if (!current) throw new Error('库文件不见了')
  // saveVault 接收的是解析后的库对象，不是文件路径
  const file = store.saveVault(current, session.dek, session.entries)
  await writeJson(VAULT_FILE, file)
}

async function changePassword(currentPassword, newPassword) {
  requireUnlocked()
  const file = await readVaultFile()
  if (!file) throw new Error('库文件不见了')
  const pass = String(newPassword || '')
  if (pass.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`新主密码至少 ${MIN_PASSWORD_LENGTH} 位`)
  }
  // 先验证旧密码，避免解锁会话被他人接管后直接改密码
  store.unlockVault(file, String(currentPassword || ''))
  const next = store.changePassword(file, session.dek, pass)
  await writeJson(VAULT_FILE, next)
  void audit('change-password', 'ok')
  return true
}

/* ------------------------------ 条目操作 ------------------------------ */

function findEntry(idOrQuery) {
  const needle = String(idOrQuery || '').trim()
  if (!needle) return null
  const exact = session.entries.find((entry) => entry.id === needle)
  if (exact) return exact
  const lower = needle.toLowerCase()
  const matches = session.entries.filter((entry) => {
    const hay = [entry.title, entry.username, entry.url, entry.service, entry.issuer, entry.account, entry.group]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return hay.includes(lower)
  })
  return matches.length === 1 ? matches[0] : null
}

function searchEntries(query) {
  const needle = String(query || '').trim().toLowerCase()
  const rows = needle
    ? session.entries.filter((entry) => {
        const hay = [entry.title, entry.username, entry.url, entry.service, entry.issuer, entry.account, entry.group, ...(entry.tags || [])]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(needle)
      })
    : session.entries.slice()
  return entriesLib.sortEntries(rows).map(entriesLib.listView)
}

async function upsertEntry(input) {
  requireUnlocked()
  const id = String(input && input.id ? input.id : '').trim()
  const existing = id ? session.entries.find((entry) => entry.id === id) : null
  if (id && !existing) throw new Error('找不到要更新的条目')
  const normalized = entriesLib.normalizeEntry(
    {
      ...existing,
      ...input,
      type: input && input.type ? input.type : existing ? existing.type : '',
      id: existing ? existing.id : undefined,
      createdAt: existing ? existing.createdAt : undefined,
      usedAt: existing ? existing.usedAt : 0,
    },
    { existingId: existing ? existing.id : undefined }
  )
  if (existing) {
    const index = session.entries.indexOf(existing)
    session.entries[index] = normalized
  } else {
    session.entries.push(normalized)
  }
  await persist()
  void audit(existing ? 'entry-update' : 'entry-create', `${normalized.type}:${normalized.title}`)
  return entriesLib.publicView(normalized)
}

async function deleteEntry(id) {
  requireUnlocked()
  const index = session.entries.findIndex((entry) => entry.id === id)
  if (index < 0) throw new Error('找不到这条条目')
  const [removed] = session.entries.splice(index, 1)
  session.sessionAllowed.delete(id)
  await persist()
  void audit('entry-delete', `${removed.type}:${removed.title}`)
  return true
}

async function setAccess(id, access) {
  requireUnlocked()
  const entry = session.entries.find((row) => row.id === id)
  if (!entry) throw new Error('找不到这条条目')
  if (!entriesLib.ACCESS_MODES.includes(access)) throw new Error('未知的权限档位')
  entry.access = access
  entry.updatedAt = Date.now()
  await persist()
  void audit('entry-access', `${entry.title} -> ${access}`)
  return entriesLib.publicView(entry)
}

function secretValue(entry) {
  const field = entriesLib.SECRET_FIELD[entry.type]
  return field ? String(entry[field] || '') : ''
}

function totpFor(entry) {
  return totpLib.generateTotp({
    secret: entry.secret,
    digits: entry.digits,
    period: entry.period,
    algorithm: entry.algorithm,
  })
}

async function markUsed(entry) {
  entry.usedAt = Date.now()
  try {
    await persist()
  } catch {
    /* 用后时间写失败不影响取用 */
  }
}

/* ------------------------------ 一次性令牌 / 待确认 ------------------------------ */

function prunePending() {
  const now = Date.now()
  for (let i = pending.length - 1; i >= 0; i -= 1) {
    if (now - pending[i].createdAt > 5 * 60_000) pending.splice(i, 1)
  }
  while (pending.length > MAX_PENDING) pending.shift()
  for (const [token, row] of tokens) {
    if (row.expiresAt < now || row.used) tokens.delete(token)
  }
}

function newPending(entry, action, reason) {
  prunePending()
  const existing = pending.find(
    (row) => row.entryId === entry.id && row.action === action && row.status === 'waiting'
  )
  if (existing) return existing
  const row = {
    id: crypto.randomUUID(),
    entryId: entry.id,
    title: entry.title,
    type: entry.type,
    action,
    reason: String(reason || '').slice(0, 300),
    status: 'waiting',
    createdAt: Date.now(),
  }
  pending.push(row)
  void audit('pending', `${entry.title}:${action}`)
  return row
}

function approvedPending(entryId, action) {
  const row = pending.find(
    (item) => item.entryId === entryId && item.action === action && item.status === 'approved'
  )
  if (!row) return null
  pending.splice(pending.indexOf(row), 1)
  return row
}

function approvePending(id, remember) {
  const row = pending.find((item) => item.id === id)
  if (!row) throw new Error('请求不在了，可能已过期')
  row.status = 'approved'
  row.approvedAt = Date.now()
  if (remember) session.sessionAllowed.add(row.entryId)
  void audit('approve', `${row.title}:${row.action}`)
  return row
}

function denyPending(id) {
  const row = pending.find((item) => item.id === id)
  if (!row) return false
  row.status = 'denied'
  void audit('deny', `${row.title}:${row.action}`)
  return true
}

function issueToken(entryId, action) {
  const token = crypto.randomBytes(32).toString('hex')
  tokens.set(token, {
    entryId,
    action,
    expiresAt: Date.now() + 60_000,
    used: false,
  })
  prunePending()
  return token
}

function consumeToken(token) {
  prunePending()
  const row = tokens.get(String(token || ''))
  if (!row || row.used || row.expiresAt < Date.now()) return null
  row.used = true
  tokens.delete(String(token))
  return row
}

/* ------------------------------ 视图 ------------------------------ */

function publicState() {
  maybeAutoLock()
  const exists = Boolean(loaded ? null : null) // 占位，真实存在性在 async 版本里查
  return {
    ok: true,
    dir: DIR,
    exists,
    locked: locked(),
    unlockedAt: session.unlockedAt,
    lastUsed: session.lastUsed,
    autoLockMinutes: config.autoLockMinutes,
    guard: null,
    pending: pending
      .filter((row) => row.status === 'waiting')
      .map((row) => ({
        id: row.id,
        title: row.title,
        type: row.type,
        action: row.action,
        reason: row.reason,
        createdAt: row.createdAt,
      })),
    entries: locked() ? [] : entriesLib.sortEntries(session.entries).map(entriesLib.listView),
  }
}

async function fullState() {
  const state = publicState()
  state.exists = await vaultExists()
  state.entryCount = locked() ? 0 : session.entries.length
  state.guard = await guardSummary()
  if (!locked()) {
    state.entries = entriesLib.sortEntries(session.entries).map(entriesLib.publicView)
  }
  return state
}

/* ------------------------------ HTTP 路由 ------------------------------ */

function sendJson(res, status, body) {
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(text),
  })
  res.end(text)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 2 * 1024 * 1024) {
        reject(new Error('请求体太大'))
        req.destroy()
        return
      }
      raw += chunk.toString('utf8')
    })
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(new Error('请求体不是合法 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function sameOrigin(req) {
  const host = req.headers.host
  const origin = req.headers.origin
  if (origin) {
    try {
      return new URL(origin).host === host
    } catch {
      return false
    }
  }
  // dsh 渲染进程的部分同源请求不带 Origin / Sec-Fetch-Site，
  // 只拦明确跨站的 Origin；其余交给主密码、自动锁与限流兜底。
  return true
}

async function handleRoute(req, res) {
  if (!sameOrigin(req)) {
    sendJson(res, 403, { ok: false, error: '跨站请求被拒绝' })
    return
  }
  const url = new URL(req.url || '/', 'http://localhost')
  const route = url.pathname.slice(ROUTE_PREFIX.length) || '/'
  const method = String(req.method || 'GET').toUpperCase()

  try {
    if (route === '/state' && method === 'GET') {
      sendJson(res, 200, await fullState())
      return
    }

    if (route === '/parse-otpauth' && method === 'POST') {
      const body = await readBody(req)
      const parsed = totpLib.parseOtpauth(String(body.uri || ''))
      sendJson(res, 200, { ok: true, entry: parsed })
      return
    }

    if (route === '/qr.js' && method === 'GET') {
      const code = await fs.readFile(QR_SCRIPT, 'utf8')
      res.writeHead(200, {
        'content-type': 'application/javascript; charset=utf-8',
        'cache-control': 'no-store',
        'content-length': Buffer.byteLength(code),
      })
      res.end(code)
      return
    }

    if (route === '/config' && method === 'POST') {
      const body = await readBody(req)
      const minutes = Number(body.autoLockMinutes)
      if (!Number.isFinite(minutes) || minutes < 0 || minutes > 120) {
        sendJson(res, 400, { ok: false, error: '自动锁时间需要在 0–120 分钟之间' })
        return
      }
      config.autoLockMinutes = minutes
      await saveConfig()
      sendJson(res, 200, { ok: true, autoLockMinutes: minutes })
      return
    }

    if (route === '/vault/create' && method === 'POST') {
      const body = await readBody(req)
      if (String(body.confirm || '') !== 'CREATE') {
        sendJson(res, 400, { ok: false, error: '需要确认创建（confirm=CREATE）' })
        return
      }
      const result = await createVault(body.password)
      sendJson(res, 200, { ok: true, ...result })
      return
    }

    if (route === '/vault/unlock' && method === 'POST') {
      const body = await readBody(req)
      const result = await unlock(body.password)
      sendJson(res, 200, { ok: true, ...result })
      return
    }

    if (route === '/vault/lock' && method === 'POST') {
      lock('panel')
      sendJson(res, 200, { ok: true, locked: true })
      return
    }

    if (route === '/vault/change-password' && method === 'POST') {
      const body = await readBody(req)
      await changePassword(body.currentPassword, body.newPassword)
      sendJson(res, 200, { ok: true })
      return
    }

    if (route === '/hello/status' && method === 'GET') {
      const file = await readVaultFile()
      let available = false
      let text = ''
      try {
        const info = await helloLib.helloAvailability()
        available = Boolean(info.ok)
        text = info.text || ''
      } catch (error) {
        text = messageOf(error)
      }
      sendJson(res, 200, { ok: true, available, text, enabled: Boolean(file && file.helloWrap) })
      return
    }

    if (route === '/hello/enable' && method === 'POST') {
      requireUnlocked()
      const info = await helloLib.helloAvailability()
      if (!info.ok) throw new Error('这台设备用不了 Windows Hello：' + (info.text || ''))
      const verify = await helloLib.helloVerify('启用 Windows Hello 解锁')
      if (!verify.ok) throw new Error(verify.text || 'Windows Hello 没有通过')
      const file = await readVaultFile()
      if (!file) throw new Error('还没有建库')
      file.helloWrap = await helloLib.dpapiProtect(session.dek.toString('base64'))
      await writeJson(VAULT_FILE, file)
      sendJson(res, 200, { ok: true, enabled: true })
      return
    }

    if (route === '/hello/disable' && method === 'POST') {
      requireUnlocked()
      const file = await readVaultFile()
      if (file && file.helloWrap) {
        delete file.helloWrap
        await writeJson(VAULT_FILE, file)
      }
      sendJson(res, 200, { ok: true, enabled: false })
      return
    }

    if (route === '/hello/unlock' && method === 'POST') {
      const result = await unlockWithHello()
      sendJson(res, 200, { ok: true, ...result })
      return
    }

    if (route === '/entry' && method === 'POST') {
      const body = await readBody(req)
      const view = await upsertEntry(body)
      sendJson(res, 200, { ok: true, entry: view })
      return
    }

    if (route === '/entry/delete' && method === 'POST') {
      const body = await readBody(req)
      await deleteEntry(String(body.id || ''))
      sendJson(res, 200, { ok: true })
      return
    }

    if (route === '/entry/access' && method === 'POST') {
      const body = await readBody(req)
      const view = await setAccess(String(body.id || ''), String(body.access || ''))
      sendJson(res, 200, { ok: true, entry: view })
      return
    }

    if (route === '/use' && method === 'POST') {
      const body = await readBody(req)
      const entry = findEntry(body.id)
      if (!entry) {
        sendJson(res, 404, { ok: false, error: '找不到这条条目' })
        return
      }
      const action = String(body.action || 'copy')
      if (action === 'code') {
        if (entry.type !== 'totp') {
          sendJson(res, 400, { ok: false, error: '这条不是 2FA 验证码' })
          return
        }
        const code = totpFor(entry)
        await markUsed(entry)
        sendJson(res, 200, {
          ok: true,
          code: code.code,
          formatted: totpLib.formatCode(code.code),
          remaining: code.remaining,
          period: code.period,
          token: issueToken(entry.id, 'code'),
        })
        return
      }
      const value = secretValue(entry)
      await markUsed(entry)
      sendJson(res, 200, {
        ok: true,
        value,
        token: issueToken(entry.id, 'copy'),
      })
      return
    }

    if (route === '/pending' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        items: pending
          .filter((row) => row.status === 'waiting')
          .map((row) => ({
            id: row.id,
            title: row.title,
            type: row.type,
            action: row.action,
            reason: row.reason,
            createdAt: row.createdAt,
          })),
      })
      return
    }

    if (route === '/pending/approve' && method === 'POST') {
      const body = await readBody(req)
      const row = approvePending(String(body.id || ''), Boolean(body.remember))
      sendJson(res, 200, { ok: true, request: row })
      return
    }

    if (route === '/pending/deny' && method === 'POST') {
      const body = await readBody(req)
      sendJson(res, 200, { ok: denyPending(String(body.id || '')) })
      return
    }

    if (route === '/audit' && method === 'GET') {
      const list = await readJson(AUDIT_FILE, [])
      sendJson(res, 200, { ok: true, items: Array.isArray(list) ? list.slice(0, 50) : [] })
      return
    }

    if (route === '/export' && method === 'GET') {
      const raw = await fs.readFile(VAULT_FILE)
      sendJson(res, 200, { ok: true, file: raw.toString('base64'), name: 'vault.json' })
      return
    }

    if (route === '/import' && method === 'POST') {
      requireUnlocked()
      const body = await readBody(req)
      const text = Buffer.from(String(body.file || ''), 'base64').toString('utf8')
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        throw new Error('导入的文件不是合法 JSON')
      }
      const inspected = store.inspectVault(parsed)
      if (!inspected.ok) throw new Error(inspected.error || '导入的文件不是钥匙环库')
      // 先验证密码，再覆盖现有库；密码错时不能把旧库写坏。
      const opened = store.unlockVault(parsed, String(body.password || ''))
      await writeJson(VAULT_FILE, parsed)
      session.dek = opened.dek
      session.entries = opened.entries
      session.unlockedAt = Date.now()
      session.lastUsed = Date.now()
      session.sessionAllowed.clear()
      void audit('import', `${session.entries.length} entries`)
      sendJson(res, 200, { ok: true, entries: session.entries.length })
      return
    }

    sendJson(res, 404, { ok: false, error: '没有这个接口' })
  } catch (error) {
    sendJson(res, 400, { ok: false, error: messageOf(error) })
  }
}

/* ------------------------------ 工具定义 ------------------------------ */

function tool(name, description, properties, required, execute) {
  const parameters = { type: 'object', properties: properties || {} }
  if (required && required.length > 0) parameters.required = required
  return {
    name,
    description,
    parameters,
    output: {
      schema: {},
      render(_args, value) {
        return [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }]
      },
    },
    async execute(args, exec) {
      try {
        return await execute(args, exec)
      } catch (error) {
        // 统一收成 {ok:false}，别把异常抛回宿主循环
        return { ok: false, error: messageOf(error) }
      }
    },
  }
}

function needString(args, key, label) {
  const value = String((args && args[key]) || '').trim()
  if (!value) throw new Error(`${label || key} 不能为空`)
  return value
}

/* ------------------------------ 插件入口 ------------------------------ */

export function apply(ctx) {
  void (async () => {
    await loadConfig()
  })()

  // 空闲锁不能只在工具调用时才检查；没有计时器的话，面板开着永远不会自己锁上。
  const autoLockTimer = setInterval(() => {
    try {
      maybeAutoLock()
    } catch (error) {
      ctx.logger?.warn?.(`dsh-keyring: 自动锁检查失败 ${messageOf(error)}`)
    }
  }, 30_000)
  if (typeof autoLockTimer.unref === 'function') autoLockTimer.unref()

  if (ctx.webServer && typeof ctx.webServer.register === 'function') {
    const registerRoute = () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: ROUTE_PREFIX,
        handler: handleRoute,
      })
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => registerRoute())
    } else {
      registerRoute()
    }
  } else {
    ctx.logger?.warn?.('dsh-keyring: 宿主未提供 webServer，设置页将不可用')
  }

  if (!ctx.tools || typeof ctx.tools.register !== 'function') {
    ctx.logger?.warn?.('dsh-keyring: 宿主未提供 tools，工具不会注册')
    return
  }

  ctx.tools.register(
    tool(
      'keyring_status',
      '查看钥匙环状态：是否已建库、是否锁定、条目数量、自动锁时间。不返回任何秘密。',
      {},
      [],
      async () => {
        maybeAutoLock()
        return {
          ok: true,
          exists: await vaultExists(),
          locked: locked(),
          entryCount: locked() ? 0 : session.entries.length,
          autoLockMinutes: config.autoLockMinutes,
          guard: await guardSummary(),
          pending: pending.filter((row) => row.status === 'waiting').length,
          dir: DIR,
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_list',
      '列出钥匙环里的条目（脱敏）。只显示类型、标题、账号、权限档位，不含密码 / Key / 笔记正文。',
      {
        query: { type: 'string', description: '可选，按标题 / 账号 / 服务名模糊过滤' },
      },
      [],
      async (args) => {
        requireUnlocked()
        return { ok: true, entries: searchEntries(args.query) }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_get',
      '按 id 或标题查一条条目，返回 secret:// 引用和脱敏详情。引用本身不能解密；真正取用请调用 keyring_use。',
      {
        id: { type: 'string', description: '条目 id 或唯一标题' },
      },
      ['id'],
      async (args) => {
        requireUnlocked()
        const entry = findEntry(needString(args, 'id'))
        if (!entry) return { ok: false, error: '找不到这条条目，或者标题不够唯一' }
        return {
          ok: true,
          ref: `secret://${entry.id}`,
          entry: entriesLib.publicView(entry),
          access: entry.access,
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_use',
      '请求取用一条条目。plaintext 档直接返回明文；ask / session 档会创建一条待确认请求，用户必须在 dsh 设置页点允许。确认后再次调用一次即可领取。',
      {
        id: { type: 'string', description: '条目 id 或唯一标题' },
        action: { type: 'string', enum: ['copy', 'code'], description: 'copy 取密码 / Key / 笔记正文；code 取 TOTP 验证码' },
        reason: { type: 'string', description: '为什么需要，会显示在确认卡片上' },
      },
      ['id'],
      async (args) => {
        requireUnlocked()
        const entry = findEntry(needString(args, 'id'))
        if (!entry) return { ok: false, error: '找不到这条条目，或者标题不够唯一' }
        const action = String(args.action || (entry.type === 'totp' ? 'code' : 'copy'))
        if (action === 'code' && entry.type !== 'totp') {
          return { ok: false, error: '这条不是 2FA 验证码' }
        }
        if (entry.access === 'panel-only') {
          return {
            ok: false,
            ref: `secret://${entry.id}`,
            error: '这条设为「只给面板」，Agent 不能取用。请在设置页里手动复制。',
          }
        }
        if (entry.access === 'plaintext') {
          if (action === 'code') {
            const code = totpFor(entry)
            await markUsed(entry)
            return {
              ok: true,
              mode: 'plaintext',
              code: code.code,
              formatted: totpLib.formatCode(code.code),
              remaining: code.remaining,
              period: code.period,
            }
          }
          const value = secretValue(entry)
          await markUsed(entry)
          return { ok: true, mode: 'plaintext', value, ref: `secret://${entry.id}` }
        }
        const already = approvedPending(entry.id, action)
        if (already) {
          if (action === 'code') {
            const code = totpFor(entry)
            await markUsed(entry)
            return {
              ok: true,
              mode: 'confirmed',
              code: code.code,
              formatted: totpLib.formatCode(code.code),
              remaining: code.remaining,
              period: code.period,
            }
          }
          const value = secretValue(entry)
          await markUsed(entry)
          return { ok: true, mode: 'confirmed', value, ref: `secret://${entry.id}` }
        }
        if (entry.access === 'session' && session.sessionAllowed.has(entry.id)) {
          if (action === 'code') {
            const code = totpFor(entry)
            await markUsed(entry)
            return {
              ok: true,
              mode: 'session',
              code: code.code,
              formatted: totpLib.formatCode(code.code),
              remaining: code.remaining,
              period: code.period,
            }
          }
          const value = secretValue(entry)
          await markUsed(entry)
          return { ok: true, mode: 'session', value, ref: `secret://${entry.id}` }
        }
        const row = newPending(entry, action, args.reason)
        return {
          ok: true,
          pending: true,
          requestId: row.id,
          ref: `secret://${entry.id}`,
          hint: '已把请求放到 dsh 设置页的「钥匙环」卡片，点允许后再次调用 keyring_use 领取。',
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_totp',
      '直接取一条 TOTP 条目的当前验证码。仍受该条目的权限档位约束；panel-only 不可用。',
      {
        id: { type: 'string', description: '条目 id 或唯一标题' },
        reason: { type: 'string', description: '为什么需要，会显示在确认卡片上' },
      },
      ['id'],
      async (args) => {
        requireUnlocked()
        const entry = findEntry(needString(args, 'id'))
        if (!entry) return { ok: false, error: '找不到这条条目，或者标题不够唯一' }
        if (entry.type !== 'totp') return { ok: false, error: '这条不是 2FA 验证码' }
        if (entry.access === 'panel-only') {
          return { ok: false, error: '这条设为「只给面板」，请到设置页里看验证码。' }
        }
        if (entry.access === 'plaintext' || (entry.access === 'session' && session.sessionAllowed.has(entry.id))) {
          const code = totpFor(entry)
          await markUsed(entry)
          return { ok: true, mode: entry.access, code: code.code, formatted: totpLib.formatCode(code.code), remaining: code.remaining, period: code.period }
        }
        const already = approvedPending(entry.id, 'code')
        if (already) {
          const code = totpFor(entry)
          await markUsed(entry)
          return { ok: true, mode: 'confirmed', code: code.code, formatted: totpLib.formatCode(code.code), remaining: code.remaining, period: code.period }
        }
        const row = newPending(entry, 'code', args.reason)
        return {
          ok: true,
          pending: true,
          requestId: row.id,
          hint: '已把请求放到 dsh 设置页的「钥匙环」卡片，点允许后再次调用 keyring_totp 领取。',
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_unlock',
      '用主密码解锁钥匙环。密码可以直接传，也可以先写进一个本地文件再用 passwordFile 读取；后者不会把密码留在对话里，推荐使用。',
      {
        password: { type: 'string', description: '主密码（会进入对话记录，不推荐）' },
        passwordFile: { type: 'string', description: '保存主密码的本地文件绝对路径（推荐）' },
      },
      [],
      async (args) => {
        let password = String(args.password || '')
        if (!password && args.passwordFile) {
          const file = path.resolve(String(args.passwordFile))
          password = (await fs.readFile(file, 'utf8')).replace(/\r?\n$/, '')
        }
        if (!password) return { ok: false, error: '需要 password 或 passwordFile' }
        try {
          const result = await unlock(password)
          return { ok: true, entries: result.entries, unlockedAt: session.unlockedAt }
        } catch (error) {
          return { ok: false, error: messageOf(error) }
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_lock',
      '立即锁定钥匙环，清空内存里的 DEK 与明文条目。',
      {},
      [],
      async () => {
        lock('tool')
        return { ok: true, locked: true }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_save',
      '保存或更新一条条目。secret / password / key / body 等明文会进入本轮对话记录；更安全的做法是在 dsh 设置页的「钥匙环」卡片里添加。',
      {
        id: { type: 'string', description: '可选，传了就更新这条；不传则新建' },
        type: { type: 'string', enum: ['password', 'totp', 'api_key', 'note'] },
        title: { type: 'string' },
        access: { type: 'string', enum: ['panel-only', 'ask', 'session', 'plaintext'] },
        username: { type: 'string' },
        password: { type: 'string' },
        url: { type: 'string' },
        secret: { type: 'string', description: 'TOTP 的 Base32 secret' },
        issuer: { type: 'string' },
        account: { type: 'string' },
        digits: { type: 'number' },
        period: { type: 'number' },
        algorithm: { type: 'string', enum: ['sha1', 'sha256', 'sha512'] },
        key: { type: 'string', description: 'API Key' },
        service: { type: 'string' },
        scope: { type: 'string' },
        body: { type: 'string', description: '安全笔记正文' },
        group: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        note: { type: 'string' },
      },
      ['type'],
      async (args) => {
        requireUnlocked()
        try {
          const view = await upsertEntry(args)
          return { ok: true, entry: view }
        } catch (error) {
          return { ok: false, error: messageOf(error) }
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_delete',
      '删除一条条目。删除后无法恢复，必须传 confirm="DELETE"。',
      {
        id: { type: 'string', description: '条目 id' },
        confirm: { type: 'string', description: '二次确认，必须传 DELETE' },
      },
      ['id', 'confirm'],
      async (args) => {
        if (String(args.confirm || '') !== 'DELETE') {
          return { ok: false, error: '需要 confirm="DELETE" 才会删除' }
        }
        try {
          requireUnlocked()
          await deleteEntry(needString(args, 'id'))
          return { ok: true, deleted: true }
        } catch (error) {
          return { ok: false, error: messageOf(error) }
        }
      }
    )
  )

  ctx.tools.register(
    tool(
      'keyring_open',
      '告诉用户去哪里打开钥匙环：dsh 设置 → 钥匙环。这个插件没有独立窗口，所有操作都在设置卡片里。',
      {},
      [],
      async () => ({
        ok: true,
        hint: '请在 dsh 设置页左侧找到「钥匙环」分组；解锁、添加、查看和确认取用都在那张卡片里。',
        dir: DIR,
      })
    )
  )
}
