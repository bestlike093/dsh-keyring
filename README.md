# dsh-keyring

DeepSeek Harness 的本机钥匙环。密码、2FA 验证码、API Key 和安全笔记收进一个加密库；Agent 默认只能看到 `secret://` 引用，真正取用要在设置页里点确认。

## 功能

- 四类条目：`password` / `totp` / `api_key` / `note`
- 每条单独设置 Agent 权限：
  - `panel-only`：Agent 拿不到，只能在设置页手动复制
  - `ask`：每次取用都要在设置页点允许
  - `session`：本次解锁内第一次确认后不再问
  - `plaintext`：Agent 直接拿到明文（慎用）
- 主密码至少 12 位；scrypt（N=2¹⁷, r=8, p=1）派生 KEK，包裹随机 DEK；条目用 AES-256-GCM
- 解锁后无操作自动锁（默认 5 分钟，可调 0–120 分钟）；到点后面板开着也会锁上
- 2FA 支持 `otpauth://` 链接导入，也支持上传二维码截图在本机解码（图片不上传）
- 可选 Windows Hello 解锁：DEK 由 DPAPI 绑到当前 Windows 账户，验证通过才解开
- 面板复制后 30 秒自动清空剪贴板
- 加密库可导出 / 导入；导入前先验证密码，密码不对不会覆盖原库
- 本地审计：解锁、失败、创建、修改、删除、允许 / 拒绝都会留一条记录（不含秘密）

## 安装

把插件目录 link 到 dsh 的 desktop profile，并让 profile 的 `dsh.bundles` 包含 `dsh-keyring`：

```json
{
  "dependencies": {
    "dsh-keyring": "file:D:\\昔涟工作区\\plugins\\dsh-keyring"
  },
  "dsh": {
    "bundles": ["dsh-gh-vault", "dsh-cyrene-pet", "dsh-keyring"]
  }
}
```

> 如果 profile 已经通过 `cordis.patch.yml` 挂载了 `dsh-keyring`，就不要再把它重复写进 `bundles`；两者选一种。这个插件自带 `cordis.patch.yml`，正常情况下 link 之后会自动挂载。

重启 DeepSeek Harness，在 **设置 → 钥匙环** 里建库。

## 数据

默认写到：

```
%DSH_HOME%\plugin-data\dsh-keyring\
  vault.json    加密库（magic / kdf / wrappedKey / vault / digest）
  config.json   自动锁与失败计数
  audit.json    最近 200 条审计
```

`DSH_HOME` 默认是 `C:\Users\<你>\.dsh`。库文件可以随便备份；没有主密码打不开。

## 工具

Agent 侧工具都以 `keyring_` 开头：

| 工具 | 作用 |
| --- | --- |
| `keyring_status` | 是否建库、是否锁定、条目数、自动锁时间 |
| `keyring_list` | 脱敏列表，不含密码 / Key / 笔记正文 |
| `keyring_get` | 返回 `secret://<id>` 引用和脱敏详情 |
| `keyring_use` | 请求取用；`plaintext` 直接返回，其余档位创建待确认请求 |
| `keyring_totp` | 取当前 TOTP 验证码（仍受权限档位约束） |
| `keyring_unlock` | 用主密码或 `passwordFile` 解锁 |
| `keyring_lock` | 立即锁定，清空内存里的 DEK 与条目 |
| `keyring_save` | 保存 / 更新条目（明文会进入本轮对话，建议改用设置页） |
| `keyring_delete` | 删除条目，需要 `confirm="DELETE"` |
| `keyring_open` | 告诉用户去设置页哪里找 |

## 安全边界

- 防的是「别人拿到这台电脑」，不防「本机已经跑起来的恶意程序」。
- 主密码只用来包裹数据密钥；忘记主密码没有找回入口。
- 解锁后的 DEK 只在宿主进程内存里，锁定后清空；条目明文不会写盘。
- 设置页卡片不把密码回显到对话；取用请求的理由会显示给用户，理由由 Agent 填写，不能当作可信来源。
- 连续猜错 5 次进入 1 小时冻结；之后每档 5 次，依次为 1 天 / 1 周 / 1 个月 / 1 个季度 / 1 年 / 4 年 / 8 年。Windows Hello 连续 3 次失败折算 1 次。回拨系统时钟会被记为篡改并耗完当前档；前拨与正常等待无法区分，不做判定。
- 这个插件不访问网络，只在本机读写数据目录，并通过 PowerShell 调用 Windows 本机能力（Windows Hello 检测与验证）。

## 与 Cyrene 版的关系

加密格式与 `cyrene-keyring` 0.4.0 完全一致（同一套 `crypto-store.cjs` / `entries.cjs` / `totp.cjs`），因此两边的库文件可以互相导入。dsh 版只重写了宿主入口和设置页卡片，核心逻辑没有分叉。

## License

MIT

`lib/core/jsQR.js` 是 [jsQR](https://github.com/cozmo/jsQR) 的打包产物，按 Apache-2.0 随本项目分发，版权归其原作者。
