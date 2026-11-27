import { Readable } from 'node:stream'
import { promises as fs } from 'node:fs'
import path from 'node:path'

const HOME = path.resolve('.tmp-test-home')
process.env.DSH_HOME = HOME
await fs.rm(HOME, { recursive: true, force: true })

const mod = await import('../lib/index.js')
const tools = new Map()
let handler = null
const ctx = {
  tools: { register: (tool) => tools.set(tool.name, tool) },
  webServer: {
    register: (options) => {
      handler = options.handler
      return () => {}
    },
  },
  effect: (fn) => fn(),
  logger: { warn: () => {} },
}

mod.apply(ctx)
await new Promise((resolve) => setTimeout(resolve, 50))

function call(method, route, body) {
  return new Promise((resolve, reject) => {
    const req = new Readable({ read() {} })
    req.method = method
    req.url = '/dsh-keyring' + route
    req.headers = {
      host: 'localhost:1234',
      origin: 'http://localhost:1234',
      'content-type': 'application/json',
    }
    const res = {
      writeHead() {},
      end(text) {
        try {
          resolve(JSON.parse(text))
        } catch (error) {
          reject(error)
        }
      },
    }
    handler(req, res).catch(reject)
    if (body === undefined) {
      req.push(null)
    } else {
      req.push(JSON.stringify(body))
      req.push(null)
    }
  })
}

function assert(condition, message) {
  if (!condition) throw new Error('断言失败：' + message)
}

const password = 'correct-horse-battery'

const status0 = await tools.get('keyring_status').execute({})
assert(status0.exists === false, '初始状态下不应存在库')

const created = await call('POST', '/vault/create', { password, confirm: 'CREATE' })
assert(created.ok === true, '创建库')

const saved = await tools.get('keyring_save').execute({
  type: 'password',
  title: 'GitHub',
  username: 'bestlike093',
  password: 'p@ssw0rd-demo',
  access: 'plaintext',
})
assert(saved.ok === true, '保存密码条目：' + JSON.stringify(saved))

const savedTotp = await tools.get('keyring_save').execute({
  type: 'totp',
  title: 'Demo 2FA',
  issuer: 'Demo',
  account: 'demo@example.com',
  secret: 'JBSWY3DPEHPK3PXP',
  access: 'plaintext',
})
assert(savedTotp.ok === true, '保存 TOTP 条目：' + JSON.stringify(savedTotp))

const list = await tools.get('keyring_list').execute({})
assert(list.ok === true && list.entries.length === 2, '列表应有 2 条')
assert(!JSON.stringify(list).includes('p@ssw0rd-demo'), '列表不能泄露密码')

const got = await tools.get('keyring_get').execute({ id: 'GitHub' })
assert(got.ok === true && got.ref.startsWith('secret://'), '应返回 secret:// 引用')

const used = await tools.get('keyring_use').execute({ id: 'GitHub', action: 'copy' })
assert(used.ok === true && used.value === 'p@ssw0rd-demo', 'plaintext 档应直接返回明文')

const code = await tools.get('keyring_totp').execute({ id: 'Demo 2FA' })
assert(code.ok === true && /^\d{6}$/.test(code.code), 'TOTP 应返回 6 位码：' + JSON.stringify(code))

const panelOnly = await tools.get('keyring_save').execute({
  type: 'note',
  title: '私密笔记',
  body: '这一段不该被 Agent 拿到',
  access: 'panel-only',
})
assert(panelOnly.ok === true, '保存笔记')

const denied = await tools.get('keyring_use').execute({ id: '私密笔记', action: 'copy' })
assert(denied.ok === false, 'panel-only 应拒绝 Agent 取用')

const askEntry = await tools.get('keyring_save').execute({
  type: 'api_key',
  title: 'Demo Key',
  service: 'Demo',
  key: 'sk-demo-123456',
  access: 'ask',
})
assert(askEntry.ok === true, '保存 ask 条目')

const pendingUse = await tools.get('keyring_use').execute({ id: 'Demo Key', action: 'copy', reason: '测试' })
assert(pendingUse.ok === true && pendingUse.pending === true, 'ask 档应创建待确认请求')

const pendingList = await call('GET', '/pending')
assert(pendingList.ok === true && pendingList.items.length === 1, '面板应看到 1 条 pending')

const approved = await call('POST', '/pending/approve', { id: pendingUse.requestId, remember: true })
assert(approved.ok === true, '允许请求')

const confirmed = await tools.get('keyring_use').execute({ id: 'Demo Key', action: 'copy' })
assert(confirmed.ok === true && confirmed.value === 'sk-demo-123456', '确认后应领取到明文')

const locked = await tools.get('keyring_lock').execute({})
assert(locked.ok === true, '锁定')

const lockedList = await tools.get('keyring_list').execute({})
assert(lockedList.ok === false, '锁定后列表应失败')

const unlocked = await tools.get('keyring_unlock').execute({ password })
assert(unlocked.ok === true && unlocked.entries === 4, '解锁后应看到 4 条：' + JSON.stringify(unlocked))

const state = await call('GET', '/state')
assert(state.ok === true && state.exists === true && state.locked === false, '/state 应显示已解锁')
assert(state.entries.length === 4, '/state 应返回 4 条')
assert(state.entries.some((entry) => entry.type === 'totp' && entry.digits === 6), '/state 里应有 TOTP 详情')

await fs.rm(HOME, { recursive: true, force: true })
console.log('SMOKE_OK')
