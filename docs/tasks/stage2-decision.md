# 阶段 2 独立裁决：成套模板闭环

- 日期：2026-12-01；角色：新独立裁决者，不参与业务实现。
- 原始代码基线：`feat/template-bundles` / `56806ae`；工程 `src/app/`。
- 输入原件：`stage2-brief.md`、`stage2-analysis-a.md`、`stage2-analysis-b.md`、`../需求状态.md` 模板段、`../development-plan.md`、`../../design/stage2-ui.md`，以及实际素材库、main/preload、App、MaterialLibrary、TaskService 源码。
- A/B 已独立提交，各自完成现有 13/13 基线检查；本角色已完整读取两份原件并只读复核关键代码。未运行新增实现测试，不将基线通过当作阶段 2 通过。
- 本文件锁定阶段 2 的最小实施契约。用户已授权直接实施，无新增用户确认点；阶段 3 的后续授权由主控处理，本裁决不实施阶段 3–5。

## 1. 裁决与证据

采用 A/B 的共同存储方案：同库 v2、原字节备份、独立 `templates` 集合、五项完整快照与 revision、图片/字体共享不可变 ID、BGM 受管副本、任务副本哈希校验。套用采用 B 的单次 IPC，加前后端短 busy 门禁；FontFace 是预览增强，异步失败单独提示，不能再将已经完整提交的业务套用报告为失败。

关键可复核事实：

| 源码事实（相对 `src/app`） | 裁决依据 |
| --- | --- |
| `desktop/material-library.cjs` 的 `empty/read` 只接受 v1，`serial/locked/write` 已有串行、跨进程锁及 tmp/rename | 在现有锁内迁移/保存即可；不建第二份 JSON 或数据库 |
| 同文件 `validateConfig/defaults` 已有四类字段白名单、范围、素材类别和名称规则 | 四类规则复用，外层固定五项；不把成套模板加入旧 `TYPES` |
| 图/字体导入使用 UUID 独占文件；删除保护仅扫描 configs；BGM 外部路径可变 | 扩展模板引用保护；图/字体共享 ID，BGM 复制后冻结 |
| `main.cjs` 的 library-list 先 migrateLegacy/ensureBuiltinPresets；多个资源 IPC 分别写 selected* | 备份先于这些写入；整套不得循环调用四个旧选用接口 |
| `App.vue` 的 libraryChanged 会重新应用正在选用的单项，onMounted 并行恢复旧素材 | 清除单项来源关联；初始化有副作用的恢复必须串行并等完才应用默认 |
| `TaskService.runTask` 已复制任务素材并在其后启动 media，初始封面另复制配置素材 | 在已有复制点加哈希闭环；保持 task.json 与任务路径，不提前引入 meta/归档 |

不采用 A 的 prepare/commit token：原子性要求针对五项业务设置和资源；主进程预先读全字体字节，浏览器字体预览另报状态即可，无需把 FontFace.load 纳入业务事务。短 busy 拒绝冲突并检查代次，足以处理本阶段，无常驻队列/恢复框架。若未来要求“字体在浏览器成功显示才算业务套用”，届时再另行升级协议。

## 2. 持久化格式与迁移

库顶层：保留旧字段及其内容，`version:2`，新增 `templates:[]`、`defaultTemplateId:null`。图片/字体记录新增 `sha256`；已有缺失文件为 null，不能伪造 hash。新空库直接 v2。

模板记录 `TemplateRecord`（下列为精确字段；`deleted` 仅软删除后为 true）：

```js
{
  id: UUID, name: string, revision: positiveInteger,
  settings: TemplateSettings,
  assetHashes: AssetHashes,
  created: ISOString, updated: ISOString,
  deleted?: true
}
// 每个键都存在；值为小写 64 位 SHA-256 hex 或 null。
AssetHashes = { logo, mask, font, music, subtitleMask }
TemplateRef = { id: UUID, revision: positiveInteger, name: string }
```

`TemplateSettings` 必须恰好有以下五个键，四个对象补齐 defaults 后保存全部字段；未知字段拒绝，不把整个 App 状态序列化：

```js
{
  voice: { voice: 'zh-CN-XiaoxiaoNeural', rate: 1 },
  subtitle: {
    enabled: true, font: 'Microsoft YaHei', size: 14,
    color: 'white', position: 'bottom', maskEnabled: true,
    maskMode: 'color', maskColor: '#000000', maskOpacity: 50,
    maskImageId: null
  },
  music: { enabled: false, sourcePath: null, volume: 0.1, speed: 1 },
  cover: {
    maskMode: 'white', maskOpacity: 50, maskImageId: null,
    ipImageId: null, logoPosition: 'right', logoSize: 22,
    titlePosition: 'middle', titleAlign: 'center',
    titleColor: '#161616', titleFont: 'Microsoft YaHei',
    customFontId: null, titleSize: 84, titleWeight: 'normal',
    titleOutline: true, titleEffect: 'plain'
  },
  videoAspect: '9:16'
}
```

- 字段范围沿用当前 `validateConfig`；比例仅 `9:16/16:9/4:3/1:1/3:4`。外层缺项拒绝；分项可通过当前 defaults 补齐。不能新增 secret/provider 字段混入阶段 2。
- 命名沿用 1–60 字符与 NFKC/大小写去重；模板独立命名空间。新建和另存 revision=1，同 ID 保存成功加 1，失败不变；同 ID 更新必须带 `expectedRevision`，不匹配拒绝。
- `assetHashes` 来自库/main，不接受 renderer 传入；角色映射为 logo=cover.ipImageId、mask=cover.maskImageId、font=cover.customFontId、subtitleMask=subtitle.maskImageId、music=music.sourcePath。两处引用同一背景图合法，两角色 hash 相同。保存/解析检查所有非空引用，包括暂未启用的引用，避免把坏资源留在“完整快照”里。
- 沿用现有编辑器规范：白色封面清 maskImageId，非 custom 字体清 customFontId，纯色字幕清 maskImageId；其余标量完整保留。关闭音乐但保留已选文件时仍须复制/校验；不因 enabled=false 偷偷开启。解析返回 active assets 时禁用音乐为 null，其他未使用角色显式 null。
- 不保存四个来源预设 ID；“从已有配置填入”立即深拷贝。原预设改/删不会改变模板。机器 API key、token、秘密、连接凭据禁止进入模板；稿件/原片/封面文字/平台勾选/任务状态/URL 也不属于这五项。

迁移必须在现有 `serial/locked` 内的内部 `readAndMigrate` 完成，所有公开入口共用；不要嵌套公开 serial 方法。顺序：

1. 读取 Buffer 并校验可解析合法 v1；兼容缺 fonts，拒绝坏 JSON、未知版本、非法必要结构。拒绝时保持原文件。
2. 使用独占创建，将该 Buffer 原样写入 `material-library/backups/library-v1-<时间>-<UUID>.json`。备份失败停止；不能 JSON.parse/stringify 后当原字节备份。
3. 保留 configs/images/fonts、软删除和全部旧 migrations；补 v2 字段，对合法且存在的图/字体记录计算初始 hash，缺失/异常记录保留并提示。初始 hash 仅冻结当前字节，不能证明迁移前未被改写。
4. `migrations.libraryV2={completed:ISOString,backupFile:相对备份路径}`；按现有 tmp/rename 写 v2。写入失败原库仍为 v1，保留备份；v2 再开不重复迁移。并发首开共用旧锁，仅一份有效迁移。
5. 此迁移必须早于现有 migrateLegacy/ensureBuiltinPresets 的首个写入。之后新导入/旧素材导入均产生 hash。未知 v2 字段保留，不因刷新静默删记录/重置默认。

仅隔离目录验证迁移。真实数据切换仍遵守先关闭旧版、保留备份与版本记录；本次实现/测试不打开真实用户库。旧程序会拒绝 v2，禁止为了兼容把 version 留在 1 让旧写入绕过引用保护。

## 3. 资源与执行前校验

- 图/字体只共享已导入 UUID 文件，替换必须新 ID，rename 不改字节/hash。活动 configs 与活动 templates 同时参与 removeImage/removeFont 引用保护；错误列引用名称，模板标注“成套模板”。软删除模板解除其引用，删除默认模板同一写入清默认。文件继续保留，不增加物理 GC。
- 模板音乐保存后 `sourcePath` 必须为库 `music/<UUID>.<合法扩展名>` 的唯一受管副本。main 仅认可本次 library 音乐选择、现有音乐预设、现有模板中的已知来源；不能仅凭 renderer 提交绝对路径/目录前缀判可信。选择器仍返回原 `{name,url}`，保存时现有 `'selected'` 哨兵转换为可信路径；它不是持久化值。
- 已冻结模板音乐且 hash 一致可复用；外部/仅单项预设来源创建新 UUID 副本。先排他复制并计算/核对 hash，再写模板 JSON；失败仅删除本次新文件，旧模板/文件不动。成功也不清理旧文件。
- 解析必须同时检查 ID/用途/未删除/受管文件名/文件存在/登记 hash 与模板 hash、当前字节一致；字体字节全部读完再提交。hash 不符提示重新导入，不能自动重登记同 ID。
- `main` 保存 `selectedAssetHashes:AssetHashes` 和 `appliedTemplateRef:TemplateRef|null`。每次显式更换/清除某资源，仅更新其 hash；纯手动非模板资源可在可信选入/本次请求冻结时计算。模板套用后到生成间的改写不能重新计算成新基线。templateRef 仅来源说明，实际执行始终使用当前设置与路径，不再按 ID 回查模板。

TaskService 精确扩展（顶层，不放进 settings）：

```js
runTask({
  sourceVideo, sourceMusic, script, settings, assets,
  templateRef?: TemplateRef, expectedAssetHashes?: AssetHashes
}, options)
```

1. `runTask` 起点拷贝以上值；五项当前实际设置和平台选择冻结一次。只接受白名单的 TemplateRef/Hash 字段，禁止把任意输入对象写进 task.json。
2. 对实际会使用的 logo/mask/font/music/subtitleMask，复制到现有任务素材后计算目标 hash，与 expected 比较；有 expected 时先查源也可，但目标核验不可省略。普通无 expected 的新来源在复制前建立基线，再核对目标。未使用角色记录 null。
3. 任一缺失或不一致，在启动媒体/封面 runner 前失败，按既有 task.json failed 机制记录。源视频不在本阶段 hash/归档扩展范围，不复制原片。
4. 新任务兼容增加顶层 `templateRef`（有来源时）与 `assetHashes:AssetHashes`（任务副本实际 hash）。旧任务缺这些字段仍按原 settings/原读取方式，不能批量补写或重套当前模板。
5. 初始平台封面复制“配置素材”时也核对来自任务素材的冻结 hash，在该封面 runner 前完成。任务素材初始校验失败时任何 runner 均不启动；视频完成后才发生的封面副本失败沿用阶段 1 部分失败语义，保留有效视频并报告封面失败，不增设整套平台预复制框架。生成后用户明确修改并保存平台封面仍走旧 savePlatform 语义，不用旧模板 hash 锁住其后续编辑。
6. `runTask` 返回追加 `assetHashes` 供 main 把选择切换到任务副本时保持一致。可新增一个小型无 Electron 的 `core/asset-integrity.cjs` 共享 hash/验证复制；不引入 meta、ArchiveService、CLI 或后台服务。

## 4. 精确存储、IPC 与组件契约

下列新接口名固定。UUID/ISO/Hash 均为字符串；对象只含列出字段，`?` 为省略可选字段。新 IPC 错误统一 `{error:string,code:string}`；至少区分 `INVALID_TEMPLATE/REVISION_CONFLICT/TEMPLATE_NOT_FOUND/ASSET_UNAVAILABLE/DRAFT_BUSY/STALE_DRAFT`。保留旧 IPC 的现有返回格式。

存储层（普通 Node，不修改当前草稿）：

```js
saveTemplate({id?, expectedRevision?, name, settings}) -> TemplateRecord
removeTemplate({id, expectedRevision}) -> {ok:true, defaultTemplateId:UUID|null}
setDefaultTemplate(id /* UUID|null */) -> {ok:true, defaultTemplateId:UUID|null}
resolveTemplate(id) -> {
  item: TemplateRecord,
  assets: {logo:ResolvedImage|null, mask:ResolvedImage|null,
           font:ResolvedFont|null, music:ResolvedMusic|null,
           subtitleMask:ResolvedImage|null}
}
// 内部 Resolved* 有 file/hash/name；font 另有 bytes，图片另有 id/category。
```

`resolveTemplate` 在同一库锁读取同一完整 revision，验证所有引用并准备 active assets；不能分五次公开调用读取不同修订。内部辅助函数不重复入队。保存/设置默认也全量校验；remove 的 expectedRevision 防误删刚被其他窗口修改的模板。

`TemplateView = TemplateRecord + {missingAssets:string[], invalidAssets:string[], previewUrl:string}`；`previewUrl` 为音乐试听 URL，无音乐/失效为空串，只在 IPC/list 内生成，不持久化。UI 可打开无效模板修复，按钮不可部分套用。

```js
// library-list / studio.libraryList() 保留旧字段且追加：
{
  version:2, configs:[原ConfigView], images:[原ImageView加sha256],
  fonts:[原FontView加sha256], templates:[TemplateView],
  defaultTemplateId:UUID|null, warnings:string[]
}
// warnings 合并迁移警告、默认不存在/无效警告，不能覆盖其中一类。

studio.librarySaveTemplate({id?,expectedRevision?,name,settings})
  // library-save-template
  -> {item:TemplateView}
studio.libraryDeleteTemplate({id,expectedRevision})
  // library-delete-template
  -> {ok:true,defaultTemplateId:UUID|null}
studio.librarySetDefaultTemplate({id:UUID|null})
  // library-set-default-template
  -> {ok:true,defaultTemplateId:UUID|null}
studio.libraryUseTemplate({id,expectedRevision,draftEpoch})
  // library-use-template
  -> ApplyResult
studio.newDraft({expectedDraftEpoch})
  // new-draft，启动初始 expectedDraftEpoch=0
  -> ApplyResult
```

```js
ImageView = {id:UUID|null,name:string,url:string}
MusicView = {name:string,url:string}
FontView = {id:UUID|null,name:string,bytes:Uint8Array}
ApplyResult = {
  draftEpoch: nonNegativeInteger,
  templateRef: TemplateRef|null,
  settings: TemplateSettings,
  assets: {logo:ImageView|null,mask:ImageView|null,font:FontView|null,
           music:MusicView|null,subtitleMask:ImageView|null},
  assetHashes: AssetHashes, warning:string
}
```

- `libraryUseTemplate` 必须与列表 expectedRevision 一致，否则失败并提示刷新；warning 通常为空。请求 draftEpoch 与 main 当前不符拒绝。新建无默认/默认失效时返回完整基础五项加下述既有全局默认素材回退、templateRef=null，失效原因置 warning；不能一部分失效模板一部分基础。
- `TemplateRecord.assetHashes` 覆盖保存的全部非空引用；`ApplyResult.assetHashes`、main 的 selectedAssetHashes 则对应本次实际 active assets，某 role 的 assets=null 时 hash 也为 null，避免禁用音乐遗留旧 hash。任务再按实际字幕/封面/平台开关筛出使用角色。
- 全局默认素材回退保持原 onMounted 的 logo/mask/font 恢复语义：只读解析旧设置和受信文件，优先使用已经 migrateLegacy 的不可变库 ID，再准备路径/bytes/hash；蒙版/字体对应基础 cover 模式随恢复结果一致设置。没有素材才为 null，不能仅因新增 newDraft 把原来的默认素材全清掉。未能映射旧 ID 的兼容描述可暂 id=null（它不是模板记录，不绕过模板保存校验）。默认有效则完全使用模板，不混入 legacy 素材；回退读取失败以完整基础结果和明确 warning 处理。
- main 初始 draftEpoch=0；成功 newDraft 或 load-task 创建新的草稿身份并 +1，失败不变。旧 load-task 响应仅追加 `draftEpoch`，settings 原样保留。手动套用、selectVideo、单项配置/资源选择都不换草稿身份，也不要求它们向前端同步新 epoch；frontend 另有 uiRevision 识别操作代次。
- 两个草稿接口不接受文件路径，不接受 renderer hash。普通保存/列表/设默认没有当前草稿副作用。
- 原 librarySelectMusic/librarySelectProjectMusic、libraryPreviewFont、libraryCoverPreview、previewVoice、上传/预设编辑 API 保留，供成套编辑复用；试听与模板编辑不能调用 libraryUseMusic/UseCover 来偷改主进程草稿。

MaterialLibrary 对 App 的事件锁定：旧 `use(item)` 与 `changed(id?)` 保持；新增 `use-template({id,expectedRevision})`。模板保存/删除/默认变化发 `changed()`（不传模板 ID），然后刷新自身列表。App 接 `use-template` 后调用自身统一套用方法；不要让组件直接提交当前任务。模板编辑器允许新建、保存、另存（省略 id/expectedRevision）、删除、设/取消默认；从单项填入仅深拷贝该分项。

“另存”本阶段指模板编辑器另存完整五项。创建页临时调整不反写原模板；没有新增“任意当前草稿/旧任务一键另存”入口，主控已确认此最小范围，不宣称支持该捕获功能。

## 5. 套用原子性、短门禁与异步代次

main 新增一个进程内短 `draftMutationBusy`；无队列，无等待重试协议。进入冲突操作时同步占用，所有 await 都在占用期间，finally 释放。已在途的旧选择持有门禁，模板直接返回 DRAFT_BUSY，不能追过它提交。操作在读写前同时检查 running/platformBusy/quitting。必须覆盖：template/newDraft/load-task、原片选择清除、所有会赋 selected* 的资源选择/清除/旧 get 恢复、平台资产 activate/capture，以及 start-job 请求冻结。list、模板编辑保存、只读预览不用占草稿门禁；platform/save/render 的已有长 busy 继续约束，不能包成长期全局队列。

启动初始化特别安排：最终采用 newDraft 内的**只读 legacy 默认解析**，初始化不再并发调用会写 selected* 的 getLogo/getMask/getCoverFont；这些旧 IPC 保留供兼容使用但不再承担初始草稿恢复。若主控为局部适配临时保留旧调用，必须 getLogo → getMask → getCoverFont 串行为一条链，且整条结束后才 newDraft，不能三者 Promise.all 互相被门禁拒绝。真正只读的导出目录/项目音乐/字体选项/素材列表可并行；等待本地配置/资源准备收敛后调用一次 newDraft 并解锁表单。网络 loadVoices 在后台独立执行，**不作为解锁前提**，其完成只更新音色选项/live/提示，不修改当前 voice/rate 或重新套默认。字体预览也不阻塞业务初始化；需按代次防迟到写回。可使用 Promise.allSettled 收敛本地失败并显示警告，不得留下仍在后台写 selected* 的初始化调用。

单次套用的顺序固定：

1. 前端判断 initialized/!busy/!applying/!taskLoading/!platformBusy，捕获 draftEpoch 和本次 uiRevision，设置 applying；配置输入、弹窗字段、选择原片、加载任务、新建、生成都禁用，方法入口也检查。页面导航可直接禁止到提交结束，避免侧路平台状态改写。
2. main 占门禁，校验 epoch/revision、完整设置及全部资源/hash；把路径、URL、字体 bytes、完整响应准备到局部变量。音色始终做现有 Edge 语法/rate 校验；已有成功 live 目录时再查 membership，确认不存在则拒绝。目录尚未加载/仅 fallback 时不把未收录等同不存在，保留指定 voice 并回 warning 提示尚未确认；套用不发起网络请求、不替换音色。后台 loadVoices 不得覆盖模板 voice；预览/生成仍遵守既有可用性检查并给明确反馈，不能冒称网络可用。
3. 所有可能失败的 await 完成后再次检查 epoch/退出状态；一次同步赋五个 selected*、全部 selectedAssetHashes/appliedTemplateRef。缺少或 inactive 角色明确 null；不动原片、稿件、lastFolder、平台草稿或任务文件。提交之后没有可能失败的 await。
4. 前端收到成功且代次吻合后，在一个无 await 的函数中替换五项 refs/资源、清空四个 chosenConfigs、停止旧试听、写 templateRef 状态，显示“已套用配音、字幕、背景音乐、封面样式和视频比例”。不再调用旧单项资源 IPC。
5. 前端随后可异步加载 FontFace。使用本次 uiRevision/fontRevision 和独立 family（ID/hash）检查；只有当前代次能装入预览，不得迟到修改 titleFont/customFont/新草稿设置。FontFace 失败显示“模板已套用，字体预览不可用”，不能报整套失败，也不能静默认为 fallback 就是指定字体。真实渲染仍用已核验字体文件。

所有异步 voice preview、font preview、音乐选择、封面预览、任务加载响应，都在每次 await 后核对其操作/编辑代次与组件未卸载；关编辑器、换模板/分项、换音色/语速时递增并停止旧音频。保存失败保留编辑内容。前端仅把 page==='create' 当导航，不能当草稿身份。程序错误/渲染器退出不是本阶段保证跨进程事务恢复的范围；不得为此引入持久 token/守护队列。

## 6. 默认、历史与 UI 边界

- 默认只有两个入口：初始化收敛后的首份空白草稿；用户明确点击“新建空白任务”。两者共用 newDraft 与同一前端重置函数。有内容时先按现有 MessageBox 提示清空后果；普通套用按 UI 基线不增加重复确认。
- newDraft 准备好完整基础加全局默认素材回退、或完整有效模板后，一次重置 selectedVideo、lastFolder、platformDrafts、原片 token 关联及当前任务来源，并把 selected* 整体替换为准备结果（不是无条件置 null）；前端同步清稿件、视频、封面文字、结果、currentTaskId、平台编辑缓存，平台勾选回基础值。模板不能把这些用户内容带入。
- 设置/取消/删除默认、页面往返、refreshLibrary、libraryChanged、模板编辑/删除都不重套当前草稿。默认失效仅本次新建回基础并显示原因，不自动换别的模板、不在刷新后重试覆盖。
- 手动套用仅五项，保留稿件、原片、封面标题、平台勾选。来自历史任务也只改当前创建草稿，不调用 savePlatform 或写旧 task.json；再次生成产生新任务 ID。历史 task.settings 始终是当时的事实，禁止按当前模板/revision重建，禁止补写旧记录。
- 模板成功套用清 chosenConfigs。单项 preset 更新可以刷新列表，但不能据 appliedTemplateRef 重新解析/重套模板，也不能自动修改由该模板复制出来的当前快照。原单项功能保留，不建立模板与单项的活引用。
- 使用现有 MaterialLibrary/暖白橙色卡片/Element Plus/样式预览；五项分组复用字段，通过 activeDraft 别名或小组件实现，不复制两套长表单。样式示意含视频画幅/字幕、平台封面；封面比例仍由平台决定。有视频可复用真实首帧封面预览，无视频标示意。
- 配音/BGM 分别试听；音乐预览设 volume 与 playbackRate，无音乐/关闭字幕明确状态，不渲染整段视频作预览。实际检查 1300×900 和 840×650，允许正常滚动、不能裁掉主要操作。

## 7. 写入分工、验收与回滚

| 所有者 | 唯一写入范围/交付 |
| --- | --- |
| 主控/backend/App 作者 | material-library、main/preload、TaskService/asset-integrity、App.vue 和创建页局部 CSS；实现本契约及单元/IPC/真实输出检查 |
| MaterialLibrary UI 作者 | `src/MaterialLibrary.vue` 及其局部 CSS/必要独占小组件；按第 4 节调用 API/发事件，不修改 App/main/共享契约 |
| 隐藏 UI harness 作者 | 测试启动器/测试 fixture 与证据目录；隔离 appData/documents/temp、show:false、离线声音列表及试听，不改生产业务 |
| 新独立审查/测试角色 | 只读审查与实际隔离验收；实现者自检不能代替 |

接口若必须调整，由主控先更新本契约并通知另一写入方，不通过各自猜测适配。旧“v2 未知”测试在正式实现时可改为未来版本，以保留原未知版本不覆盖意图；裁决者不改既有测试。

必须新增并留证据：

1. v1 原始 Buffer 备份相等、缺 fonts/软删除/迁移标记保留、并发只迁移一次、备份/rename失败原库不变、未知/坏库不覆盖。
2. 五项非默认值存/改/revision/另存/重开；修改删除四个来源预设后模板不变；模板独有引用保护、源 BGM 改删不影响副本；秘密/未知字段/伪路径拒绝。
3. 最后一个资源失败时五项/所有 selected* 保持；禁用资源完整清除；旧在途选择与套用冲突确定拒绝、旧 FontFace/试听不污染新草稿；single config 更新不重套。
4. 两个默认入口正确、首次初始化无 late getter 覆盖、后台慢音色列表不锁住表单且不替换模板 voice、刷新导航不默认；无默认/失效默认完整回基础加既有全局素材；历史任务前后文件树 hash 不变，旧 settings 恢复原样。
5. TaskService 源/目标副本 hash 不符时 runner 调用为 0；正常 MP4、三平台 JPG、task.settings/assetHashes 一致，既有导出/平台编辑回归。
6. 隔离隐藏 Electron 的真实 DOM 操作与截图，实际查看模板列表/五分组/分别试听/创建页/失效错误及两尺寸布局。测试禁止真实网络 TTS，不展示/激活用户窗口。只 build/单测不能称 UI 验收。听感未真实核验需单列局限。

不触碰真实素材、历史任务或原片，不装依赖、不修改 ACL、不启动真实第三方。代码可按本阶段差异回退到检查点；不删除用户数据、不改写 Git 历史。真实库回退必须先停所有写入并另存当前 v2/资源，再恢复已验证 v1 备份；不能静默覆盖并丢弃 v2 后续修改。

完成门槛为实现、自检、独立审查、独立运行/截图证据全部达到本范围。缺少真实 TTS/冻结包/系统可听感证据据实报告；不以此冒称第三方已接通或阶段 4/5 已完成。
