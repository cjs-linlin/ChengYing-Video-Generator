# 阶段 3：本地配音连接存储实现

2026-12-01。实现作者子任务；范围依据 `stage3-brief.md`。仅新增 `src/app/desktop/tts-connections.cjs`、`src/app/tests/tts-connections.test.cjs` 和本文；未提交、未动阶段 2 基线或其他生产文件。开发者自检已通过，等待主控整合及独立审查、独立操作测试，不代表阶段 3 整体验收。

## API 与公开字段

CommonJS 导出 `{ createTtsConnections }`。`createTtsConnections(userDataDir)` 返回以下异步方法：

- `list() -> public[]`。
- `save({ id?, expectedRevision?, name, baseUrl, keyAction: 'keep'|'set'|'clear', apiKey? }) -> public`。
- `remove({ id, expectedRevision }) -> { ok: true }`。

`public` 的精确字段为 `{ id, revision, name, baseUrl, hasKey, provider: 'reserved', implemented: false, created, updated }`。`list` 与 `save` 均逐字段生成新对象，不导出原始 Key 读取入口。无内置 Edge 记录，无网络请求或引擎实现。素材库/任务/连接引用检查由主控负责，存储不依赖素材库。

新增 ID 为小写 UUIDv4，`revision=1`；更新必须提供当前 `expectedRevision`，成功后加一并保留 `created`，`updated` 不早于上一修订。删除同样检查修订号，并实际删除该记录。缺失记录与旧修订分别拒绝；新建不能指定修订号。

`name` 去除首尾空白后为 1–60 个 Unicode 码点，不含 C0/C1/DEL 控制字符。唯一性比较使用 NFKC → 去首尾空白 → 小写；保留用户输入的名称字形。`baseUrl` 限 2048 个 UTF-16 单元，要求绝对 HTTP(S)，允许 localhost/IPv6 HTTP；拒绝 userinfo、query、fragment（包括空 `?`/`#`）、内部空白、反斜杠和控制字符，使用 URL 的规范化 `href` 保存。

`keep` 保持当前 Key（新连接保持无 Key）；`set` 必须传字符串 `apiKey`，非全空白、最多 4096 个 UTF-16 单元且不含控制字符，原值保存；`clear` 删除 Key 字段。只有 `set` 允许传 `apiKey` 字段，其他操作即使传 `undefined` 也拒绝。保存与删除只接收上述已列字段。

## 文件 schema 与事务

唯一持久数据文件为 `<userDataDir>/secrets.json`，UTF-8 JSON：

```json
{
  "version": 1,
  "connections": [
    {
      "id": "UUIDv4",
      "revision": 1,
      "name": "服务名称",
      "baseUrl": "https://voice.example.invalid/v1",
      "provider": "reserved",
      "implemented": false,
      "created": "ISO-8601 UTC 毫秒时间",
      "updated": "ISO-8601 UTC 毫秒时间"
    }
  ]
}
```

记录可额外具有字符串 `apiKey`；无 Key 时省略。公开 `hasKey` 根据该字段是否存在实时派生，不冗余落盘。根对象及记录不接受未知字段；对记录 ID、唯一名称、修订、固定 provider/implemented、合法规范 URL/名称、时间以及 Key 均重新验证。文件缺失视为空列表；读操作不创建 `secrets.json`。损坏 JSON、非法 schema、重复记录或未来版本均拒绝，不迁移、不覆盖、不回显原始片段。

每个实例有短串行队列，所有读写再使用 `<userDataDir>/tts-connections/.connections-lock` 目录锁跨进程协调。锁重试间隔 50ms、最长 10 秒，沿用素材库对 Windows 短暂 EEXIST/EPERM/EACCES 的重试；超时不强删锁。操作结束释放自身锁；锁释放失败时返回静态错误，调用方应刷新核对，不能据此推断此前写入一定未提交。

保存将公开数据和 Key 一起写入同目录 `.secrets-<UUIDv4>.tmp`：`open('wx', 0600)` → 完整写入并关闭 → `rename` 替换目标 → 清理自身临时文件。只有成功创建临时文件后才清理，避免删除 `wx` 冲突文件。写入、关闭或 rename 失败不改原 `secrets.json` 字节；临时文件清理采用最终清理流程。没有跨两个持久文件的事务，没有 keyring、系统配置或第三方依赖。应用不记录请求或凭据。

## 稳定错误 code

所有错误 `message` 均为固定中文，不保留原始 `cause`，不拼接输入、文件内容、URL 或底层文件错误。

| code | 含义 |
| --- | --- |
| `INVALID_CONNECTION` | 字段、名称、URL、Key 操作、ID 或修订参数无效；包括修订号达到安全整数上限 |
| `CONNECTION_NOT_FOUND` | 更新/删除的连接不存在 |
| `REVISION_CONFLICT` | 当前记录已被修改 |
| `DUPLICATE_CONNECTION_NAME` | 规范化后同名 |
| `CONNECTIONS_CORRUPT` | JSON/schema/记录无效 |
| `CONNECTIONS_UNSUPPORTED_VERSION` | 整数版本大于 1 |
| `CONNECTIONS_READ_FAILED` | 文件读取失败（缺失文件除外） |
| `CONNECTIONS_WRITE_FAILED` | 原子写入失败 |
| `CONNECTIONS_LOCKED` | 锁等待超时，不自动删锁 |
| `CONNECTIONS_LOCK_FAILED` | 创建/释放锁失败 |

## 开发者自检证据

环境：Windows，Node `v24.19.0`。在 `D:\AI-Workspace\Projects\短视频工具\src\app` 执行：

```text
node --test tests/tts-connections.test.cjs
tests 13, pass 13, fail 0, skipped 0
duration_ms 3368.8251
```

覆盖空读不建秘密文件、保存/重开/删除、公开投影独立对象、UUID/修订/时间、Key 保持/替换/清除、旧修订和缺失记录、NFKC/大小写同名、名称长度、非法字段/Key/URL、JSON/未来版本/记录损坏时三种操作均保留原字节、同实例及多实例并发、3 个独立 Node 进程新增不丢记录、2 个进程竞争同修订仅一个成功、写入部分内容后故障及 rename 故障的更新/删除回滚、首次写入失败、读失败静态错误与队列恢复、锁超时不强删及恢复。

测试只使用自身创建并校验路径的隔离临时目录和明确的假 canary Key；无真实用户 secrets、真实 API、CUA 或桌面操作。模块开发完成后冻结，供主控整合。整套 IPC、引用保护、Vue、Python 回归与独立审查/测试由主控统一办理。
