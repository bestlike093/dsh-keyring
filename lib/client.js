/* dsh-keyring — 设置页卡片（客户端半）
 *
 * 挂在 dsh 设置页的 settings.section 槽位里。所有数据都通过 /dsh-keyring/*
 * 路由回到宿主半；卡片本身不落盘，也不持有主密码以外的任何秘密。
 */
window.__ModuleLoader__.load({
  id: 'dsh-keyring',
  factory: (require) => {
    const react = require('react')
    const h = react.createElement

    const PACKAGE_ID = 'dsh-keyring'
    const API = '/dsh-keyring'
    const TYPES = ['password', 'totp', 'api_key', 'note']
    const TYPE_LABEL = {
      password: '密码',
      totp: '2FA',
      api_key: 'API Key',
      note: '笔记',
    }
    const TYPE_MARK = {
      password: '🔑',
      totp: '⏱',
      api_key: '🧩',
      note: '📝',
    }
    const ACCESS_LABEL = {
      'panel-only': '只给面板',
      ask: '每次确认',
      session: '本次解锁免确认',
      plaintext: '直接给明文',
    }
    const ACCESS_HINT = {
      'panel-only': 'Agent 拿不到，只能在这里手动复制',
      ask: '每次取用都要在这里点允许',
      session: '本次解锁内第一次确认后不再问',
      plaintext: 'Agent 可直接拿到明文，慎用',
    }
    const ALGORITHMS = ['sha1', 'sha256', 'sha512']

    const CSS = `
.cyk-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 4px 2px 20px;
  color: var(--dsh-text-primary, #2c2430);
  font-size: 13px;
  line-height: 1.6;
}
.cyk-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 16px;
  background:
    radial-gradient(120% 140% at 0% 0%, rgba(255, 206, 226, 0.55), transparent 55%),
    linear-gradient(135deg, rgba(255, 246, 250, 0.96), rgba(255, 255, 255, 0.92));
  border: 1px solid rgba(224, 112, 158, 0.22);
  box-shadow: 0 8px 24px rgba(224, 112, 158, 0.08);
}
.cyk-hero h3 { margin: 0 0 2px; font-size: 15px; font-weight: 650; letter-spacing: .2px; }
.cyk-hero p { margin: 0; font-size: 12px; color: var(--dsh-text-secondary, #7c6b76); }
.cyk-hero-actions { display: flex; gap: 8px; flex-shrink: 0; }
.cyk-lock-badge {
  display: inline-flex; align-items: center; gap: 5px;
  padding: 2px 9px; border-radius: 999px;
  font-size: 11px; font-weight: 600;
  background: rgba(224, 112, 158, 0.12); color: #b04a78;
}
.cyk-tabs { display: flex; gap: 4px; border-bottom: 1px solid rgba(224, 112, 158, 0.16); }
.cyk-tab {
  appearance: none; border: 0; background: transparent; cursor: pointer;
  padding: 7px 12px; border-radius: 9px 9px 0 0; font-size: 12.5px;
  color: var(--dsh-text-secondary, #7c6b76);
}
.cyk-tab[data-on="1"] { color: #b04a78; background: rgba(224, 112, 158, 0.1); font-weight: 600; }
.cyk-panel { display: flex; flex-direction: column; gap: 10px; }
.cyk-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.cyk-input, .cyk-select, .cyk-textarea {
  box-sizing: border-box;
  border: 1px solid rgba(224, 112, 158, 0.26);
  background: rgba(255, 255, 255, 0.86);
  color: inherit; border-radius: 9px; padding: 7px 9px;
  font-size: 12.5px; outline: none; min-width: 0;
}
.cyk-input:focus, .cyk-select:focus, .cyk-textarea:focus {
  border-color: rgba(224, 112, 158, 0.62);
  box-shadow: 0 0 0 3px rgba(224, 112, 158, 0.12);
}
.cyk-input::placeholder, .cyk-textarea::placeholder { color: rgba(124, 107, 118, 0.62); }
.cyk-textarea { width: 100%; min-height: 72px; resize: vertical; font-family: inherit; }
.cyk-grow { flex: 1 1 180px; }
.cyk-btn {
  appearance: none; cursor: pointer; border-radius: 9px;
  border: 1px solid rgba(224, 112, 158, 0.32);
  background: rgba(255, 255, 255, 0.9); color: #a84370;
  padding: 7px 12px; font-size: 12.5px; font-weight: 550;
  transition: background .15s ease, transform .1s ease;
}
.cyk-btn:hover { background: rgba(255, 238, 245, 0.96); }
.cyk-btn:active { transform: translateY(1px); }
.cyk-btn[disabled] { opacity: .5; cursor: default; }
.cyk-btn-primary {
  background: linear-gradient(135deg, #e0709e, #d05a8a);
  border-color: transparent; color: #fff;
  box-shadow: 0 4px 12px rgba(224, 112, 158, 0.28);
}
.cyk-btn-primary:hover { background: linear-gradient(135deg, #e57ba6, #d66895); }
.cyk-btn-ghost { border-color: transparent; background: transparent; color: #a84370; }
.cyk-btn-danger { border-color: rgba(190, 70, 90, 0.3); color: #b0424f; background: rgba(255, 245, 246, 0.9); }
.cyk-list { display: flex; flex-direction: column; gap: 7px; }
.cyk-item {
  display: flex; align-items: flex-start; gap: 10px;
  padding: 10px 12px; border-radius: 13px;
  border: 1px solid rgba(224, 112, 158, 0.14);
  background: rgba(255, 255, 255, 0.76);
}
.cyk-item:hover { border-color: rgba(224, 112, 158, 0.3); background: #fff; }
.cyk-mark {
  width: 30px; height: 30px; flex-shrink: 0;
  display: grid; place-items: center; border-radius: 10px;
  background: rgba(255, 226, 238, 0.76); font-size: 15px;
}
.cyk-main { flex: 1; min-width: 0; }
.cyk-title { font-weight: 600; font-size: 13px; display: flex; gap: 7px; align-items: center; flex-wrap: wrap; }
.cyk-sub { font-size: 11.5px; color: var(--dsh-text-secondary, #7c6b76); margin-top: 1px; word-break: break-all; }
.cyk-chip {
  display: inline-block; padding: 1px 7px; border-radius: 999px;
  font-size: 10.5px; font-weight: 600; background: rgba(224, 112, 158, 0.12); color: #b04a78;
}
.cyk-chip[data-tone="warn"] { background: rgba(214, 150, 40, 0.15); color: #9a6b10; }
.cyk-chip[data-tone="danger"] { background: rgba(190, 70, 90, 0.14); color: #a83a48; }
.cyk-actions { display: flex; gap: 5px; align-items: center; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end; }
.cyk-mini {
  appearance: none; cursor: pointer; border: 1px solid rgba(224, 112, 158, 0.24);
  background: rgba(255, 255, 255, 0.8); color: #a84370;
  border-radius: 8px; padding: 4px 8px; font-size: 11.5px;
}
.cyk-mini:hover { background: #fff0f6; }
.cyk-mini[disabled] { opacity: .45; cursor: default; }
.cyk-empty {
  padding: 22px 16px; text-align: center; border-radius: 14px;
  border: 1px dashed rgba(224, 112, 158, 0.3);
  color: var(--dsh-text-secondary, #7c6b76); font-size: 12.5px;
  background: rgba(255, 248, 251, 0.6);
}
.cyk-note { margin: 0; font-size: 11.5px; color: var(--dsh-text-secondary, #7c6b76); }
.cyk-error { color: #b0424f; font-size: 12px; white-space: pre-wrap; }
.cyk-ok { color: #3f8a68; font-size: 12px; }
.cyk-form {
  display: flex; flex-direction: column; gap: 8px;
  padding: 12px; border-radius: 13px;
  background: rgba(255, 247, 251, 0.72);
  border: 1px solid rgba(224, 112, 158, 0.2);
}
.cyk-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
@media (max-width: 560px) { .cyk-form-grid { grid-template-columns: 1fr; } }
.cyk-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.cyk-field > span { font-size: 11px; color: var(--dsh-text-secondary, #7c6b76); }
.cyk-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 18px; letter-spacing: 1px; font-weight: 700; color: #a84370;
}
.cyk-inline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cyk-pending {
  padding: 10px 12px; border-radius: 13px;
  background: rgba(255, 244, 231, 0.86);
  border: 1px solid rgba(214, 150, 40, 0.35);
}
.cyk-pending h4 { margin: 0 0 2px; font-size: 12.5px; color: #8a5c0c; }
.cyk-pending p { margin: 0 0 8px; font-size: 11.5px; color: #8a6a35; }
.cyk-split { height: 1px; background: rgba(224, 112, 158, 0.14); margin: 2px 0; }
.cyk-kv { display: grid; grid-template-columns: 92px 1fr; gap: 4px 10px; font-size: 12px; }
.cyk-kv b { font-weight: 600; color: #8f5c72; }
.cyk-scroll { max-height: 360px; overflow: auto; padding-right: 2px; }
.cyk-scroll::-webkit-scrollbar { width: 7px; }
.cyk-scroll::-webkit-scrollbar-thumb { background: rgba(224, 112, 158, 0.32); border-radius: 999px; }
`

    async function api(path, options) {
      const opts = Object.assign(
        { headers: { 'content-type': 'application/json' }, credentials: 'same-origin' },
        options || {}
      )
      const res = await fetch(API + path, opts)
      let data = null
      try {
        data = await res.json()
      } catch {
        data = null
      }
      if (!data || data.ok !== true) {
        throw new Error((data && data.error) || `请求失败（HTTP ${res.status}）`)
      }
      return data
    }

    function post(path, body) {
      return api(path, { method: 'POST', body: JSON.stringify(body || {}) })
    }

    function copyText(text) {
      const value = String(text == null ? '' : text)
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(value).then(() => true).catch(() => fallbackCopy(value))
      }
      return Promise.resolve(fallbackCopy(value))
    }

    function fallbackCopy(value) {
      const area = document.createElement('textarea')
      area.value = value
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      let ok = false
      try {
        ok = document.execCommand('copy')
      } catch {
        ok = false
      }
      document.body.removeChild(area)
      return ok
    }

    function fmtTime(ms) {
      if (!ms) return '—'
      const d = new Date(ms)
      const pad = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }

    function Field(props) {
      return h('label', { className: 'cyk-field' },
        h('span', null, props.label),
        props.children
      )
    }

    function KeyringSection() {
      const [tab, setTab] = react.useState('items')
      const [state, setState] = react.useState({
        exists: false,
        locked: true,
        entries: [],
        pending: [],
        autoLockMinutes: 5,
        hello: { available: false, enabled: false, text: '' },
        guard: { stage: 0, stageLabel: '1 小时', limit: 5, remaining: 5, locked: false, waitMs: 0, waitText: '' },
      })
      const [status, setStatus] = react.useState('')
      const [error, setError] = react.useState('')
      const [busy, setBusy] = react.useState(false)
      const [password, setPassword] = react.useState('')
      const [confirm, setConfirm] = react.useState('')
      const [query, setQuery] = react.useState('')
      const [showAdd, setShowAdd] = react.useState(false)
      const [showSettings, setShowSettings] = react.useState(false)
      const [confirmDelete, setConfirmDelete] = react.useState('')
      const [revealed, setRevealed] = react.useState({})
      const [visibleUntil, setVisibleUntil] = react.useState({})
      const [totpNow, setTotpNow] = react.useState(Date.now())
      const [importPass, setImportPass] = react.useState('')
      const importRef = react.useRef(null)
      const clipboardTimer = react.useRef(null)

      const refresh = react.useCallback(async () => {
        try {
          const [data, helloInfo] = await Promise.all([
            api('/state'),
            api('/hello/status').catch(() => null),
          ])
          setState({
            exists: Boolean(data.exists),
            locked: Boolean(data.locked),
            entries: Array.isArray(data.entries) ? data.entries : [],
            pending: Array.isArray(data.pending) ? data.pending : [],
            autoLockMinutes: Number.isFinite(Number(data.autoLockMinutes)) ? Number(data.autoLockMinutes) : 5,
            dir: data.dir || '',
            entryCount: Number(data.entryCount) || 0,
            hello: helloInfo
              ? {
                  available: Boolean(helloInfo.available),
                  enabled: Boolean(helloInfo.enabled),
                  text: helloInfo.text || '',
                }
              : { available: false, enabled: false, text: '' },
            guard: data.guard
              ? {
                  stage: Number(data.guard.stage) || 0,
                  stageLabel: data.guard.stageLabel || '1 小时',
                  limit: Number(data.guard.limit) || 5,
                  remaining: Number(data.guard.remaining),
                  locked: Boolean(data.guard.locked),
                  waitMs: Number(data.guard.waitMs) || 0,
                  waitText: data.guard.waitText || '',
                }
              : { stage: 0, stageLabel: '1 小时', limit: 5, remaining: 5, locked: false, waitMs: 0, waitText: '' },
          })
          setError('')
        } catch (err) {
          setError(String(err.message || err))
        }
      }, [])

      react.useEffect(() => {
        void refresh()
        const timer = setInterval(() => void refresh(), 2500)
        return () => clearInterval(timer)
      }, [refresh])

      react.useEffect(() => {
        const timer = setInterval(() => setTotpNow(Date.now()), 1000)
        return () => clearInterval(timer)
      }, [])

      react.useEffect(() => () => {
        if (clipboardTimer.current) clearTimeout(clipboardTimer.current)
      }, [])

      const flash = (text) => {
        setStatus(text)
        setError('')
        setTimeout(() => setStatus(''), 3200)
      }

      const fail = (err) => {
        setError(String(err && err.message ? err.message : err))
        setStatus('')
      }

      const run = async (fn) => {
        if (busy) return
        setBusy(true)
        try {
          await fn()
        } catch (err) {
          fail(err)
        } finally {
          setBusy(false)
        }
      }

      const unlock = () => run(async () => {
        await post('/vault/unlock', { password })
        setPassword('')
        await refresh()
        flash('已解锁')
      })

      const unlockByHello = () => run(async () => {
        await post('/hello/unlock', {})
        setPassword('')
        await refresh()
        flash('Windows Hello 已通过，钥匙环已解锁')
      })

      const create = () => run(async () => {
        if (password !== confirm) throw new Error('两次输入的主密码不一致')
        await post('/vault/create', { password, confirm: 'CREATE' })
        setPassword('')
        setConfirm('')
        await refresh()
        flash('钥匙环已创建')
      })

      const lock = () => run(async () => {
        await post('/vault/lock', {})
        await refresh()
        flash('已锁定')
      })

      const approve = (id, remember) => run(async () => {
        await post('/pending/approve', { id, remember })
        await refresh()
        flash(remember ? '已允许，并在本次解锁内记住' : '已允许这一次')
      })

      const deny = (id) => run(async () => {
        await post('/pending/deny', { id })
        await refresh()
        flash('已拒绝')
      })

      const useEntry = (entry, action) => run(async () => {
        const data = await post('/use', { id: entry.id, action })
        if (action === 'code') {
          await copyText(data.code)
          flash(`验证码 ${data.code} 已复制，${data.remaining} 秒后失效`)
        } else {
          await copyText(data.value)
          const until = Date.now() + 30_000
          setVisibleUntil((prev) => Object.assign({}, prev, { [entry.id]: until }))
          if (clipboardTimer.current) clearTimeout(clipboardTimer.current)
          clipboardTimer.current = setTimeout(() => {
            void copyText('')
            setVisibleUntil({})
            flash('30 秒到了，剪贴板和面板里的明文都收起来了')
          }, 30_000)
          flash('已复制，30 秒后自动清空剪贴板')
        }
      })

      const reveal = (entry) => run(async () => {
        const data = await post('/use', { id: entry.id, action: 'copy' })
        const until = Date.now() + 15_000
        setRevealed((prev) => Object.assign({}, prev, { [entry.id]: data.value }))
        setVisibleUntil((prev) => Object.assign({}, prev, { [entry.id]: until }))
        setTimeout(() => {
          setRevealed((prev) => {
            const next = Object.assign({}, prev)
            delete next[entry.id]
            return next
          })
        }, 15_000)
      })

      const remove = (entry) => run(async () => {
        if (confirmDelete !== entry.id) {
          setConfirmDelete(entry.id)
          setTimeout(() => setConfirmDelete((current) => (current === entry.id ? '' : current)), 4000)
          return
        }
        await post('/entry/delete', { id: entry.id })
        setConfirmDelete('')
        await refresh()
        flash('已删除')
      })

      const changeAccess = (entry, access) => run(async () => {
        await post('/entry/access', { id: entry.id, access })
        await refresh()
        flash(`「${entry.title}」的权限已改为${ACCESS_LABEL[access] || access}`)
      })

      const saveConfig = (minutes) => run(async () => {
        await post('/config', { autoLockMinutes: minutes })
        await refresh()
        flash(minutes > 0 ? `已设为 ${minutes} 分钟无操作自动锁` : '已关闭自动锁')
      })

      const enableHello = () => run(async () => {
        await post('/hello/enable', {})
        await refresh()
        flash('Windows Hello 解锁已启用')
      })

      const disableHello = () => run(async () => {
        await post('/hello/disable', {})
        await refresh()
        flash('Windows Hello 解锁已停用')
      })

      const exportVault = () => run(async () => {
        const data = await api('/export')
        const bin = atob(data.file)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
        const blob = new Blob([bytes], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = 'dsh-keyring-vault.json'
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        flash('已导出加密库（没有主密码打不开）')
      })

      const importVault = (file) => run(async () => {
        if (!file) return
        const pass = importPass.trim()
        if (!pass) throw new Error('先在下面填备份密码')
        if (typeof window !== 'undefined' && !window.confirm('导入会替换当前整个钥匙环，现有条目会被覆盖。确定继续吗？')) return
        const buf = await file.arrayBuffer()
        const bytes = new Uint8Array(buf)
        let bin = ''
        for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i])
        const data = await post('/import', { file: btoa(bin), password: pass })
        setImportPass('')
        await refresh()
        flash(`已恢复备份，共 ${data.entries} 条`)
      })

      const filtered = state.entries.filter((entry) => {
        const needle = query.trim().toLowerCase()
        if (!needle) return true
        const hay = [entry.title, entry.username, entry.url, entry.service, entry.issuer, entry.account, entry.group]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(needle)
      })

      const locked = state.locked
      const notCreated = !state.exists

      const hero = h('div', { className: 'cyk-hero' },
        h('div', null,
          h('h3', null, '钥匙环'),
          h('p', null, locked
            ? (notCreated ? '还没有建库。设一个至少 12 位的主密码，密码和 2FA 才能存进来。' : '已锁定。解锁后才能查看条目、确认 Agent 的取用请求。')
            : `已解锁 · ${state.entryCount || state.entries.length} 条 · ${state.autoLockMinutes > 0 ? state.autoLockMinutes + ' 分钟无操作自动锁' : '不自动锁'}`)
        ),
        h('div', { className: 'cyk-hero-actions' },
          h('span', { className: 'cyk-lock-badge' }, locked ? '🔒 已锁定' : '🔓 已解锁'),
          !locked ? h('button', { type: 'button', className: 'cyk-btn', onClick: lock, disabled: busy }, '锁定') : null
        )
      )

      if (notCreated) {
        return h('div', { className: 'cyk-card' },
          h('style', null, CSS),
          hero,
          h('div', { className: 'cyk-form' },
            h(Field, { label: '主密码（至少 12 位）' },
              h('input', {
                className: 'cyk-input',
                type: 'password',
                value: password,
                autoComplete: 'new-password',
                placeholder: '例如：一句只有你记得的话',
                onChange: (event) => setPassword(event.target.value),
                onKeyDown: (event) => { if (event.key === 'Enter') create() },
              })),
            h(Field, { label: '再输一次' },
              h('input', {
                className: 'cyk-input',
                type: 'password',
                value: confirm,
                autoComplete: 'new-password',
                onChange: (event) => setConfirm(event.target.value),
                onKeyDown: (event) => { if (event.key === 'Enter') create() },
              })),
            h('p', { className: 'cyk-note' }, '主密码只用来包裹数据密钥。忘记主密码 = 数据打不开，没有找回入口。'),
            h('div', { className: 'cyk-row' },
              h('button', { type: 'button', className: 'cyk-btn cyk-btn-primary', onClick: create, disabled: busy }, busy ? '创建中…' : '创建钥匙环'))
          ),
          status ? h('p', { className: 'cyk-ok' }, status) : null,
          error ? h('p', { className: 'cyk-error' }, error) : null
        )
      }

      if (locked) {
        return h('div', { className: 'cyk-card' },
          h('style', null, CSS),
          hero,
          h('div', { className: 'cyk-form' },
            h(Field, { label: '主密码' },
              h('input', {
                className: 'cyk-input',
                type: 'password',
                value: password,
                autoComplete: 'current-password',
                placeholder: '输入主密码解锁',
                onChange: (event) => setPassword(event.target.value),
                onKeyDown: (event) => { if (event.key === 'Enter') unlock() },
              })),
            h('div', { className: 'cyk-row' },
              h('button', { type: 'button', className: 'cyk-btn cyk-btn-primary', onClick: unlock, disabled: busy || state.guard.locked }, busy ? '解锁中…' : '解锁'),
              state.hello.available && state.hello.enabled
                ? h('button', { type: 'button', className: 'cyk-btn', onClick: unlockByHello, disabled: busy || state.guard.locked }, '用 Windows Hello 解锁')
                : null,
              h('span', { className: 'cyk-note' },
                state.autoLockMinutes > 0
                  ? `解锁后 ${state.autoLockMinutes} 分钟无操作会自动锁上；可在设置里改。`
                  : '当前关掉了自动锁；可在设置里改。')
            ),
            state.guard.locked
              ? h('p', { className: 'cyk-error' }, `尝试次数用完了，当前第 ${state.guard.stage + 1} 档（${state.guard.stageLabel}），请 ${state.guard.waitText}后再试。`)
              : h('p', { className: 'cyk-note' }, `本档（${state.guard.stageLabel}）还可以试 ${state.guard.remaining} / ${state.guard.limit} 次；用完会进入下一档等待。`)
          ),
          status ? h('p', { className: 'cyk-ok' }, status) : null,
          error ? h('p', { className: 'cyk-error' }, error) : null
        )
      }

      const pendingList = state.pending || []

      return h('div', { className: 'cyk-card' },
        h('style', null, CSS),
        hero,
        h('div', { className: 'cyk-tabs' },
          h('button', { type: 'button', className: 'cyk-tab', 'data-on': tab === 'items' ? '1' : '0', onClick: () => setTab('items') }, '条目'),
          h('button', { type: 'button', className: 'cyk-tab', 'data-on': tab === 'settings' ? '1' : '0', onClick: () => setTab('settings') }, '设置'),
          h('button', { type: 'button', className: 'cyk-tab', 'data-on': tab === 'about' ? '1' : '0', onClick: () => setTab('about') }, '说明')
        ),

        pendingList.length > 0
          ? h('div', { className: 'cyk-panel' },
              h('h4', { style: { margin: '2px 0 0', fontSize: 13 } }, `Agent 正在请求 ${pendingList.length} 项取用`),
              pendingList.map((row) =>
                h('div', { className: 'cyk-pending', key: row.id },
                  h('h4', null, `${row.title} · ${TYPE_LABEL[row.type] || row.type} · ${row.action === 'code' ? '验证码' : '复制明文'}`),
                  h('p', null, row.reason ? `理由：${row.reason}` : 'Agent 没有写理由'),
                  h('div', { className: 'cyk-row' },
                    h('button', { type: 'button', className: 'cyk-mini', onClick: () => approve(row.id, false), disabled: busy }, '允许这一次'),
                    h('button', { type: 'button', className: 'cyk-mini', onClick: () => approve(row.id, true), disabled: busy }, '允许并记住本次解锁'),
                    h('button', { type: 'button', className: 'cyk-mini', onClick: () => deny(row.id), disabled: busy }, '拒绝')
                  ))
              )
            )
          : null,

        tab === 'items'
          ? h('div', { className: 'cyk-panel' },
              h('div', { className: 'cyk-row' },
                h('input', {
                  className: 'cyk-input cyk-grow',
                  value: query,
                  placeholder: '搜索标题 / 账号 / 服务…',
                  onChange: (event) => setQuery(event.target.value),
                }),
                h('button', { type: 'button', className: 'cyk-btn cyk-btn-primary', onClick: () => setShowAdd((v) => !v) }, showAdd ? '收起' : '＋ 添加'),
                h('button', { type: 'button', className: 'cyk-btn', onClick: exportVault, disabled: busy }, '导出加密库')
              ),
              showAdd ? h(AddForm, { onDone: async () => { setShowAdd(false); await refresh(); flash('已保存') }, onError: fail }) : null,
              filtered.length === 0
                ? h('div', { className: 'cyk-empty' },
                    query ? '没有匹配的条目。' : '钥匙环还是空的。点「添加」存第一条密码或 2FA。')
                : h('div', { className: 'cyk-list cyk-scroll' }, filtered.map((entry) => {
                    const isVisible = revealed[entry.id] && visibleUntil[entry.id] > Date.now()
                    return h('div', { className: 'cyk-item', key: entry.id },
                      h('div', { className: 'cyk-mark' }, TYPE_MARK[entry.type] || '🔹'),
                      h('div', { className: 'cyk-main' },
                        h('div', { className: 'cyk-title' },
                          entry.title,
                          h('span', { className: 'cyk-chip' }, TYPE_LABEL[entry.type] || entry.type),
                          entry.access === 'plaintext' ? h('span', { className: 'cyk-chip', 'data-tone': 'danger' }, '明文') : null,
                          entry.access === 'panel-only' ? h('span', { className: 'cyk-chip', 'data-tone': 'warn' }, '仅面板') : null
                        ),
                        h('div', { className: 'cyk-sub' },
                          [entry.username, entry.account, entry.service, entry.issuer, entry.url]
                            .filter(Boolean)
                            .join(' · ') || '（没有账号信息）'),
                        isVisible ? h('div', { className: 'cyk-sub', style: { marginTop: 4 } }, `明文：${revealed[entry.id]}`) : null,
                        entry.type === 'totp'
                          ? h('div', { className: 'cyk-inline', style: { marginTop: 4 } },
                              h('span', { className: 'cyk-code' }, '••• •••'),
                              h('span', { className: 'cyk-note' }, '点「验证码」查看'))
                          : null
                      ),
                      h('div', { className: 'cyk-actions' },
                        entry.type === 'totp'
                          ? h('button', { type: 'button', className: 'cyk-mini', onClick: () => useEntry(entry, 'code'), disabled: busy }, '验证码')
                          : h('button', { type: 'button', className: 'cyk-mini', onClick: () => useEntry(entry, 'copy'), disabled: busy }, '复制'),
                        h('button', { type: 'button', className: 'cyk-mini', onClick: () => reveal(entry), disabled: busy }, '看'),
                        h('select', {
                          className: 'cyk-select',
                          value: entry.access,
                          title: ACCESS_HINT[entry.access] || '',
                          onChange: (event) => changeAccess(entry, event.target.value),
                        }, Object.keys(ACCESS_LABEL).map((key) =>
                          h('option', { key, value: key }, ACCESS_LABEL[key]))),
                        h('button', {
                          type: 'button',
                          className: 'cyk-mini',
                          style: confirmDelete === entry.id ? { background: '#fff0f1', color: '#a83a48' } : {},
                          onClick: () => remove(entry),
                          disabled: busy,
                        }, confirmDelete === entry.id ? '再点一次删除' : '删除')
                      ))
                  }))
            )
          : null,

        tab === 'settings'
          ? h('div', { className: 'cyk-panel' },
              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '自动锁'),
                h('div', { className: 'cyk-row' },
                  h('span', { className: 'cyk-note' }, '无操作多久自动锁上：'),
                  h('select', {
                    className: 'cyk-select',
                    value: String(state.autoLockMinutes),
                    onChange: (event) => saveConfig(Number(event.target.value)),
                  }, [0, 1, 3, 5, 10, 20, 30, 60].map((m) =>
                    h('option', { key: m, value: String(m) }, m === 0 ? '不自动锁' : `${m} 分钟`)))
                ),
                h('p', { className: 'cyk-note' },
                  state.autoLockMinutes > 0
                    ? `当前：${state.autoLockMinutes} 分钟无操作自动锁上。`
                    : '当前：不自动锁，只有手动锁定或退出 dsh 才会清掉密钥。')
              ),

              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, 'Windows Hello'),
                h('p', { className: 'cyk-note' },
                  state.hello.available
                    ? (state.hello.enabled
                        ? '已启用。锁定后可以直接用 Windows Hello 解锁，不用输主密码。'
                        : '这台设备支持 Windows Hello，可以启用它来免输主密码解锁。')
                    : `这台设备现在用不了 Windows Hello：${state.hello.text || '没有配置 PIN 或生物识别'}`),
                h('div', { className: 'cyk-row' },
                  state.hello.enabled
                    ? h('button', { type: 'button', className: 'cyk-btn cyk-btn-danger', onClick: disableHello, disabled: busy }, '停用 Hello 解锁')
                    : h('button', { type: 'button', className: 'cyk-btn', onClick: enableHello, disabled: busy || !state.hello.available }, '启用 Hello 解锁'),
                  h('span', { className: 'cyk-note' }, 'Hello 只负责确认是号主本人；密钥仍由 Windows DPAPI 保护。'))
              ),

              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '数据位置与备份'),
                h('p', { className: 'cyk-note' }, state.dir || '（未知）'),
                h('p', { className: 'cyk-note' }, '库文件是加密的；把它拷走没有主密码也解不开。'),
                h('div', { className: 'cyk-row' },
                  h('button', { type: 'button', className: 'cyk-btn', onClick: exportVault, disabled: busy }, '导出加密库'),
                  h('button', { type: 'button', className: 'cyk-btn', onClick: () => importRef.current && importRef.current.click(), disabled: busy }, '导入加密库'),
                  h('input', {
                    type: 'file',
                    accept: '.json,application/json',
                    ref: importRef,
                    style: { display: 'none' },
                    onChange: (event) => {
                      const file = event.target.files && event.target.files[0]
                      event.target.value = ''
                      void importVault(file)
                    },
                  })
                ),
                h(Field, { label: '备份密码（导入时用）' },
                  h('input', {
                    className: 'cyk-input',
                    type: 'password',
                    value: importPass,
                    autoComplete: 'off',
                    placeholder: '导出时设的那个密码',
                    onChange: (event) => setImportPass(event.target.value),
                  })),
                h('p', { className: 'cyk-note' }, '导入是恢复备份：会替换当前整个库，现有条目不会合并。')
              ),
              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '改主密码'),
                h(ChangePassword, { onDone: () => flash('主密码已更新'), onError: fail })
              )
            )
          : null,

        tab === 'about'
          ? h('div', { className: 'cyk-panel' },
              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '它是怎么保护你的'),
                h('div', { className: 'cyk-kv' },
                  h('b', null, '加密'), h('span', null, 'scrypt（N=2¹⁷, r=8, p=1）派生 KEK，再包裹随机 DEK；每个条目单独用 AES-256-GCM 加密。'),
                  h('b', null, '主密码'), h('span', null, '只在你输入的那一下出现在内存里；不写盘、不发给模型，也没有找回入口。'),
                  h('b', null, '解锁状态'), h('span', null, 'DEK 只在内存中。自动锁（默认 5 分钟，可关）或手动锁定会立即清空。'),
                  h('b', null, 'Windows Hello'), h('span', null, '启用后，DEK 会再用当前 Windows 账户的 DPAPI 包一层；Hello 确认是号主本人，DPAPI 保管密钥。'),
                  h('b', null, 'Agent 取用'), h('span', null, '默认只返回 secret:// 引用。每次复制明文或读验证码都要在这里点「允许」；「直接给明文」会跳过确认。'),
                  h('b', null, '2FA'), h('span', null, 'TOTP 按 RFC 6238 本地计算，支持 SHA-1/256/512、6/8 位、30/60 秒；可用 otpauth 链接或二维码截图导入。'),
                  h('b', null, '剪贴板'), h('span', null, '面板复制后 30 秒自动清空；Hello 连续失败 3 次折算 1 次密码失败。')
                )
              ),

              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '哪些事它做不到'),
                h('div', { className: 'cyk-kv' },
                  h('b', null, '不防本机恶意软件'), h('span', null, '能在这个 Windows 账户下运行的程序，理论上可以读内存、截剪贴板，或绕过 Hello 直接调 DPAPI。'),
                  h('b', null, '不防键盘记录'), h('span', null, '主密码输入过程可能被系统级记录器捕获；请先确认这台电脑本身可信。'),
                  h('b', null, '不防忘记密码'), h('span', null, '没有服务端、没有找回邮件、没有后门。主密码丢了，库就真的打不开了。'),
                  h('b', null, '不接管系统钥匙串'), h('span', null, '它不会读取浏览器保存的密码，也不会自动填充网页。'),
                  h('b', null, '二维码识别'), h('span', null, '只在本机用 jsQR 解码，图片不会上传；模糊、反光或裁切过多的截图可能识别失败。')
                )
              ),

              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '备份与迁移'),
                h('p', { className: 'cyk-note' }, '导出得到的是整个加密库文件（vault.json）：包含所有条目、盐和包裹后的 DEK，但不包含主密码。'),
                h('p', { className: 'cyk-note' }, '恢复时在「设置 → 数据位置与备份」里选文件、填当时的主密码。导入会替换当前整个库，不会合并。'),
                h('p', { className: 'cyk-note' }, '建议在改主密码、换电脑、重装系统之前各导出一份，放到离线介质里。')
              ),

              h('div', { className: 'cyk-form', style: { background: 'rgba(255,247,240,.82)' } },
                h('h4', { style: { margin: 0, fontSize: 13, color: '#9a5a2c' } }, '免责声明'),
                h('p', { className: 'cyk-note' }, '这是一个本地优先的个人工具，按「现状」提供，不附带任何明示或暗示的担保，也不承诺适用于高风险、合规或生产环境。'),
                h('p', { className: 'cyk-note' }, '因忘记主密码、误删库文件、磁盘损坏、系统重装、第三方软件窃取，或自行把明文交给 Agent 而造成的损失，由使用者自行承担。'),
                h('p', { className: 'cyk-note' }, '请只存放你有权保管的凭据；不要把主密码、恢复码或导出的库文件发给任何人，也不要在对话里粘贴秘密值。'),
                h('p', { className: 'cyk-note' }, '如果这台设备不是你自己独占的，建议保留自动锁，并在离开时手动锁定。')
              ),

              h('div', { className: 'cyk-form' },
                h('h4', { style: { margin: 0, fontSize: 13 } }, '版本与数据'),
                h('div', { className: 'cyk-kv' },
                  h('b', null, '插件'), h('span', null, 'dsh-keyring 0.1.0（dsh 版）'),
                  h('b', null, '数据目录'), h('span', null, state.dir || '（未知）'),
                  h('b', null, '文件'), h('span', null, 'vault.json（加密库）、config.json（自动锁设置）、audit.json（最近 200 条操作）'),
                  h('b', null, '审计'), h('span', null, '解锁、失败、取用、导入都会记一条；只记动作和时间，不记秘密。')
                )
              )
            )
          : null,

        status ? h('p', { className: 'cyk-ok' }, status) : null,
        error ? h('p', { className: 'cyk-error' }, error) : null
      )
    }

    function AddForm(props) {
      const [type, setType] = react.useState('password')
      const [form, setForm] = react.useState({
        title: '',
        group: '',
        tags: '',
        note: '',
        access: 'panel-only',
        username: '',
        password: '',
        url: '',
        issuer: '',
        account: '',
        secret: '',
        digits: '6',
        period: '30',
        algorithm: 'sha1',
        service: '',
        key: '',
        scope: '',
        body: '',
      })
      const [busy, setBusy] = react.useState(false)
      const [uri, setUri] = react.useState('')
      const [qrState, setQrState] = react.useState({ busy: false, hint: '' })
      const qrInput = react.useRef(null)

      const applyUri = async (raw) => {
        const text = String(raw || '').trim()
        if (!text) return
        try {
          const data = await post('/parse-otpauth', { uri: text })
          const entry = data.entry || {}
          setType('totp')
          setForm((prev) => Object.assign({}, prev, {
            issuer: entry.issuer || prev.issuer,
            account: entry.account || prev.account,
            secret: entry.secret || prev.secret,
            digits: String(entry.digits || 6),
            period: String(entry.period || 30),
            algorithm: entry.algorithm || 'sha1',
            title: prev.title || entry.issuer || entry.account || '',
            access: 'session',
          }))
          setUri('')
          setQrState({ busy: false, hint: '已识别并填好，确认无误后点保存就好。' })
        } catch (error) {
          setQrState({ busy: false, hint: String(error.message || error) })
        }
      }

      const loadQrScript = () => new Promise((resolve, reject) => {
        if (window.jsQR) return resolve(window.jsQR)
        const existing = document.querySelector('script[data-cyk-qr]')
        if (existing) {
          existing.addEventListener('load', () => resolve(window.jsQR))
          existing.addEventListener('error', () => reject(new Error('二维码解码脚本加载失败')))
          return
        }
        const script = document.createElement('script')
        script.src = `${API}/qr.js`
        script.dataset.cykQr = '1'
        script.onload = () => resolve(window.jsQR)
        script.onerror = () => reject(new Error('二维码解码脚本加载失败'))
        document.head.appendChild(script)
      })

      const readQr = async (file) => {
        if (!file) return
        setQrState({ busy: true, hint: '正在识别截图…' })
        try {
          const jsQR = await loadQrScript()
          if (typeof jsQR !== 'function') throw new Error('二维码解码器没有就绪')
          const bitmap = await createImageBitmap(file)
          const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(bitmap.width * scale))
          canvas.height = Math.max(1, Math.round(bitmap.height * scale))
          const context = canvas.getContext('2d')
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          const image = context.getImageData(0, 0, canvas.width, canvas.height)
          const found = jsQR(image.data, image.width, image.height)
          if (!found || !found.data) throw new Error('这张图里没有认出来的二维码，换一张清楚点的试试')
          await applyUri(found.data)
        } catch (error) {
          setQrState({ busy: false, hint: String(error.message || error) })
        }
      }

      react.useEffect(() => {
        const onPaste = (event) => {
          const data = event.clipboardData
          if (!data) return
          const items = data.items || []
          for (let i = 0; i < items.length; i += 1) {
            const item = items[i]
            if (item.type && item.type.indexOf('image/') === 0) {
              const file = item.getAsFile()
              if (file) {
                event.preventDefault()
                void readQr(file)
                return
              }
            }
          }
          const text = data.getData('text')
          if (text && /^otpauth:\/\//i.test(text.trim())) {
            event.preventDefault()
            void applyUri(text)
          }
        }
        window.addEventListener('paste', onPaste)
        return () => window.removeEventListener('paste', onPaste)
      }, [])

      const set = (key) => (event) => setForm((prev) => Object.assign({}, prev, { [key]: event.target.value }))

      const submit = async () => {
        if (busy) return
        setBusy(true)
        try {
          const payload = {
            type,
            title: form.title,
            group: form.group,
            tags: form.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
            note: form.note,
            access: form.access,
          }
          if (type === 'password') {
            payload.username = form.username
            payload.password = form.password
            payload.url = form.url
          }
          if (type === 'totp') {
            payload.issuer = form.issuer
            payload.account = form.account
            payload.secret = form.secret
            payload.digits = Number(form.digits)
            payload.period = Number(form.period)
            payload.algorithm = form.algorithm
          }
          if (type === 'api_key') {
            payload.service = form.service
            payload.key = form.key
            payload.scope = form.scope
          }
          if (type === 'note') payload.body = form.body
          await post('/entry', payload)
          await props.onDone()
        } catch (err) {
          props.onError(err)
        } finally {
          setBusy(false)
        }
      }

      return h('div', { className: 'cyk-form' },
        h('div', { className: 'cyk-row' },
          h('div', { className: 'cyk-seg', style: { display: 'flex', gap: 4, flexWrap: 'wrap' } },
            TYPES.map((key) =>
              h('button', {
                key,
                type: 'button',
                className: 'cyk-mini',
                style: type === key ? { background: '#ffe3ef', color: '#a84370', borderColor: 'rgba(224,112,158,.5)' } : {},
                onClick: () => {
                  setType(key)
                  setForm((prev) => Object.assign({}, prev, {
                    access: key === 'totp' || key === 'api_key' ? 'session' : 'panel-only',
                  }))
                },
              }, `${TYPE_MARK[key]} ${TYPE_LABEL[key]}`)))
        ),
        type === 'totp' ? h('div', { className: 'cyk-form', style: { background: 'rgba(255,240,246,.72)', border: '1px solid rgba(224,112,158,.22)' } },
          h('h4', { style: { margin: 0, fontSize: 12.5, color: '#9c3f68' } }, '从 otpauth 链接 / 二维码导入'),
          h('div', { className: 'cyk-row' },
            h('input', {
              className: 'cyk-input cyk-grow',
              value: uri,
              placeholder: 'otpauth://totp/... 直接粘贴，或在页面里 Ctrl+V 贴二维码截图',
              onChange: (event) => setUri(event.target.value),
            }),
            h('button', { type: 'button', className: 'cyk-btn', onClick: () => { void applyUri(uri) }, disabled: busy || !uri.trim() }, '读链接'),
            h('button', { type: 'button', className: 'cyk-btn', onClick: () => qrInput.current && qrInput.current.click(), disabled: busy || qrState.busy }, qrState.busy ? '识别中…' : '选截图'),
            h('input', {
              type: 'file',
              accept: 'image/*',
              ref: qrInput,
              style: { display: 'none' },
              onChange: (event) => {
                const file = event.target.files && event.target.files[0]
                event.target.value = ''
                void readQr(file)
              },
            })
          ),
          qrState.hint
            ? h('p', { className: 'cyk-note' }, qrState.hint)
            : h('p', { className: 'cyk-note' }, '服务名、账号、算法、位数、周期会自动填好；支持 otpauth 链接和二维码截图。')
        ) : null,
        h('div', { className: 'cyk-form-grid' },
          h(Field, { label: '标题' },
            h('input', { className: 'cyk-input', value: form.title, placeholder: '例如：GitHub', onChange: set('title') })),
          h(Field, { label: '分组（可选）' },
            h('input', { className: 'cyk-input', value: form.group, placeholder: '工作 / 个人', onChange: set('group') })),
          type === 'password' ? h(Field, { label: '账号' },
            h('input', { className: 'cyk-input', value: form.username, onChange: set('username') })) : null,
          type === 'password' ? h(Field, { label: '密码' },
            h('input', { className: 'cyk-input', type: 'password', value: form.password, onChange: set('password') })) : null,
          type === 'password' ? h(Field, { label: '网址（可选）' },
            h('input', { className: 'cyk-input', value: form.url, onChange: set('url') })) : null,
          type === 'totp' ? h(Field, { label: '发行方' },
            h('input', { className: 'cyk-input', value: form.issuer, placeholder: 'GitHub', onChange: set('issuer') })) : null,
          type === 'totp' ? h(Field, { label: '账号' },
            h('input', { className: 'cyk-input', value: form.account, onChange: set('account') })) : null,
          type === 'totp' ? h(Field, { label: 'Base32 secret' },
            h('input', { className: 'cyk-input', value: form.secret, placeholder: 'JBSWY3DPEHPK3PXP', onChange: set('secret') })) : null,
          type === 'totp' ? h(Field, { label: '位数 / 周期 / 算法' },
            h('div', { className: 'cyk-row' },
              h('select', { className: 'cyk-select', value: form.digits, onChange: set('digits') },
                h('option', { value: '6' }, '6 位'), h('option', { value: '8' }, '8 位')),
              h('select', { className: 'cyk-select', value: form.period, onChange: set('period') },
                [30, 60].map((p) => h('option', { key: p, value: String(p) }, `${p} 秒`))),
              h('select', { className: 'cyk-select', value: form.algorithm, onChange: set('algorithm') },
                ALGORITHMS.map((a) => h('option', { key: a, value: a }, a.toUpperCase()))))) : null,
          type === 'api_key' ? h(Field, { label: '服务' },
            h('input', { className: 'cyk-input', value: form.service, placeholder: 'DeepSeek', onChange: set('service') })) : null,
          type === 'api_key' ? h(Field, { label: 'Key' },
            h('input', { className: 'cyk-input', type: 'password', value: form.key, onChange: set('key') })) : null,
          type === 'api_key' ? h(Field, { label: '权限范围（可选）' },
            h('input', { className: 'cyk-input', value: form.scope, placeholder: '只读 / 全部', onChange: set('scope') })) : null
        ),
        type === 'note' ? h(Field, { label: '正文' },
          h('textarea', { className: 'cyk-textarea', value: form.body, onChange: set('body') })) : null,
        h(Field, { label: '备注（可选）' },
          h('input', { className: 'cyk-input', value: form.note, onChange: set('note') })),
        h(Field, { label: 'Agent 权限' },
          h('select', { className: 'cyk-select', value: form.access, onChange: set('access') },
            Object.keys(ACCESS_LABEL).map((key) =>
              h('option', { key, value: key }, `${ACCESS_LABEL[key]} — ${ACCESS_HINT[key]}`)))),
        h('div', { className: 'cyk-row' },
          h('button', { type: 'button', className: 'cyk-btn cyk-btn-primary', onClick: submit, disabled: busy }, busy ? '保存中…' : '保存'),
          h('span', { className: 'cyk-note' }, '秘密字段只发往本机路由，不会写进对话。'))
      )
    }

    function ChangePassword(props) {
      const [current, setCurrent] = react.useState('')
      const [next, setNext] = react.useState('')
      const [confirm, setConfirm] = react.useState('')
      const [busy, setBusy] = react.useState(false)
      const submit = async () => {
        if (busy) return
        if (next !== confirm) {
          props.onError(new Error('两次输入的新主密码不一致'))
          return
        }
        setBusy(true)
        try {
          await post('/vault/change-password', { currentPassword: current, newPassword: next })
          setCurrent('')
          setNext('')
          setConfirm('')
          props.onDone()
        } catch (err) {
          props.onError(err)
        } finally {
          setBusy(false)
        }
      }
      return h('div', { className: 'cyk-form', style: { background: 'rgba(255,255,255,.55)' } },
        h('div', { className: 'cyk-form-grid' },
          h(Field, { label: '当前主密码' },
            h('input', { className: 'cyk-input', type: 'password', value: current, onChange: (e) => setCurrent(e.target.value) })),
          h(Field, { label: '新主密码（至少 12 位）' },
            h('input', { className: 'cyk-input', type: 'password', value: next, onChange: (e) => setNext(e.target.value) })),
          h(Field, { label: '再输一次新密码' },
            h('input', { className: 'cyk-input', type: 'password', value: confirm, onChange: (e) => setConfirm(e.target.value) }))
        ),
        h('div', { className: 'cyk-row' },
          h('button', { type: 'button', className: 'cyk-btn', onClick: submit, disabled: busy }, busy ? '更新中…' : '更新主密码'))
      )
    }

    function apply(ctx) {
      if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function') return
      try {
        ctx.slots.inject('settings.section', () => {
          try {
            return ctx.slots.register(
              {
                name: 'settings.section',
                id: PACKAGE_ID,
                order: 34,
                label: () => '钥匙环',
              },
              KeyringSection
            )
          } catch (error) {
            console.warn('[dsh-keyring] 设置页槽位注册失败', error)
            return () => {}
          }
        })
      } catch (error) {
        console.warn('[dsh-keyring] 设置页槽位注入失败', error)
      }
    }

    const exports = { apply, inject: ['slots', 'theme'] }
    return exports
  },
})
