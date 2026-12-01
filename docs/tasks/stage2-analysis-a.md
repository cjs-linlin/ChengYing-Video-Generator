# 阶段 2 独立分析 A

- 角色：独立分析 A；日期：2026-12-01。
- 工程：`D:\AI-Workspace\Projects\短视频工具\src\app`。
- Git：`feat/template-bundles`，HEAD `56806aebf14b44f459c28b5f66f10431b6fbb37a`。
- 输入：工作区与项目 AGENTS、`docs/tasks/stage2-brief.md`、`docs/development-plan.md`、`docs/需求状态.md`、软件开发 SKILL 及 analyst/multi-agent 手册、下述实际源码及测试。
- 独立性：未读取阶段 2 分析 B 或其他阶段 2 分析结论。未修改业务代码、既有测试、真实素材库、历史任务、依赖或运行配置；没有启动 GUI、控制浏览器或调用网络 TTS。本报告是唯一新增文件。
- 初始与测试后 Git 均只有主控已建立的 `AGENTS.md` 修改和 `docs/tasks/stage2-brief.md` 新文件；未将它们视为自己的修改。

## 1. 结论与边界

建议在现有素材库 JSON 中新增独立 `templates` 集合与单一 `defaultTemplateId`，库格式升级至 v2，先按原始字节备份 v1。模板保存四类完整设置及视频比例，不保存四个预设 ID 作为配置来源；图片/字体仍使用现有不可变素材 ID，模板引用也参加删除保护；BGM 保存到库内唯一文件，记录内容哈希。模板有独立 UUID 和递增 revision。

套用需要“准备全部资源 → 字体可加载 → 校验草稿仍是原对象 → 一次提交主进程素材 → 同步替换界面五项设置”的小事务，不能循环调用现有四类选用函数。默认只从“首次空白草稿初始化完毕”及“明确新建空白草稿”入口调用，页签切换、刷新、模板编辑、历史任务打开都不调用默认。

仍使用现有 `src/MaterialLibrary.vue`、Element Plus 表单、已有预览和 App 创建页配置卡片，局部增设“成套模板”分类与一键套用栏。保持现有任务路径、`task.json`、平台编辑和导出流程；任务记录可以增加可选哈希字段，不能改写旧任务或提前实施阶段 4 的 meta/归档迁移。阶段 3–5 不属于本分析的实施范围。

## 2. 源码事实与证据

以下路径相对于工程 `src/app/`，行号来自本次读取的实际源码，而非历史文档。

| 事实 | 证据 | 对阶段 2 的影响 |
| --- | --- | --- |
| 素材库只有 voice/subtitle/music/cover 四类；空库 version 为 1 | `desktop/material-library.cjs:6–15` | 成套模板须有自己的结构，不能假设已有模板表 |
| 已有进程内串行队列和跨进程 mkdir 锁；JSON 临时文件后 rename | 同文件 `:21–58` | 在同一锁内迁移、保存模板及设置默认即可，无须数据库或新锁体系 |
| read 只接受 version 1；容许老库缺 fonts | 同文件 `:44–52` | 明确 v1→v2；未知版本/损坏数据继续拒绝，不能用 empty 覆盖 |
| 四类设置有白名单、范围、图片分类和 ID 校验 | 同文件 `:63–84` | 新模板逐类复用校验；外层必须恰好五项，禁止携带密钥/稿件/任务状态等未知字段 |
| 配置设置已深拷贝；当前没有模板 revision/默认字段 | 同文件 `:123–138` | 可复用保存习惯，但新模板的修订号应在存储层递增 |
| 图片和字体软删除并保留文件；引用检查只检查 configs | 同文件 `:157–159`、`:178–180` | 模板必须同时参加引用计算，否则原预设删除后资源可被软删除，导致模板失效 |
| 图片和字体文件为随机 ID 路径，无原地替换接口；未记录哈希 | 同文件 `:140–150`、`:161–174` | 可共享不可变 ID，无需每模板复制图片/字体；新版本补充 sha256 与缺失/篡改状态 |
| library-list 会调用旧素材迁移和内置预设初始化，实际会写库 | `desktop/main.cjs:78–103` | 测试不能对真实用户调用“仅列出”；v1 备份必须先于这些现存写入发生 |
| BGM 设置保存外部绝对路径；内置音乐才复制进库；主进程控制 selected 哨兵 | 存储 `:81`、`:96–103`；main `:126–143` | 模板只复制配置对象仍可能依赖外部音乐；模板保存时管理自己的音乐文件最可靠 |
| 主进程 selectedMusic/Logo/Mask/Font/SubtitleMask 分别持有当前素材 | main `:24–26`、`:138–159`、`:183–200` | 四次 IPC 会在中途失败时留下混合状态 |
| cover 选用在全部解析后一次赋值，字幕和音乐各自独立赋值 | main `:145–159`、`:183–189` | 可将 cover 的“先解析再提交”扩展为五项事务，不需重写渲染核心 |
| App 的 applyLibraryConfig 修改分散的 ref，最终选中原配置 ID | `src/App.vue:160–187` | 不能简单把四个 applyLibraryConfig 串行调用当作成套套用 |
| libraryChanged 会在单项配置编辑后重新套用正在选中的配置 | App `:189–194` | 套用模板时必须清除四个 chosenConfigs 的来源关联，不能让之后的单项编辑改动当前快照 |
| 初次 mounted 并行恢复旧 logo/mask/font、音色和素材库 | App `:207`；main `:292–300`、`:327–335`、`:362–370` | 这些旧素材读取本身会写主进程全局选择；默认早于其结束会被晚到结果覆盖 |
| 创建页导航只切 page，没有真正 new-draft 方法 | App `:96–107`；`:267–299` | “去创建页”不等于“新空白任务”；历史失败任务也可能回到 create |
| 历史 load-task 恢复素材及 lastFolder，但不写 task.json | main `:504–527` | 保持此读取语义；默认绝不能从恢复末尾触发 |
| start-job 从全局路径及界面设置构成完整请求 | main `:423–440` | 只更新界面而未同步全局素材，会渲染错误资源 |
| 任务服务复制图/字体/BGM/字幕蒙版至任务目录后启动后台；现在未校验复制前后哈希 | `desktop/core/task-service.cjs:52–57`、`:119–153` | 哈希闭环可在此处小改实现；不用改任务归档目录或引入 meta |
| 实际素材库组件就是 `src/MaterialLibrary.vue`，仅另有 StudioIcon | `src/MaterialLibrary.vue:1–10`；本次 `rg --files src` | 不新增第二套页面或假定 components/ 下已有组件 |
| 编辑器四类字段集中在既有组件，封面预览已有 debounce/revision 防旧响应 | MaterialLibrary `:11–43`、`:151–158` | 使用“当前编辑分项”别名复用整段字段和预览，比复制四份 UI 更容易维护 |
| 配音/字体/选音乐响应目前没有完整编辑上下文校验 | MaterialLibrary `:70–75`、`:131–134` | 成套编辑切换分项、模板、关闭编辑器时须丢弃旧异步结果 |

需求层补充证据：`docs/需求状态.md:57` 明确“新库迁移前备份 v1、关闭旧版再切换”；`:61–65` 明确 revision、先校验再整体套用、示意/真实预览区分、默认只新空白草稿、引用保护及哈希/任务副本一致性。这些是源码中尚未具备的要求。`development-plan.md` 中阶段 2“未启动”等旧进度不覆盖本次 stage2-brief 与用户明确启动授权。

## 3. 最小数据契约与迁移

### 3.1 建议结构

沿用单一 `material-library/library.json`：

```js
{
  version: 2,
  configs: [/* 现有四类，保留原 id/name/settings/created/updated/deleted */],
  images: [/* 原记录 + sha256；已缺失时 sha256 可为 null */],
  fonts: [/* 原记录 + sha256；已缺失时 sha256 可为 null */],
  templates: [{
    id: 'UUID v4', name: '日常讲解', revision: 1,
    settings: {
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
        titlePosition: 'middle', titleAlign: 'center', titleColor: '#161616',
        titleFont: 'Microsoft YaHei', customFontId: null,
        titleSize: 84, titleWeight: 'normal', titleOutline: true,
        titleEffect: 'plain'
      },
      videoAspect: '9:16'
    },
    assetHashes: { images: {}, fonts: {}, music: null },
    created: 'ISO time', updated: 'ISO time'
  }],
  defaultTemplateId: null,
  migrations: {/* 原标记完整保留，附加 v2 迁移来源/时间/备份文件名 */}
}
```

- 图片/字体哈希映射以素材 ID 为键；同一背景图供字幕与封面使用时只记一次，不能因为跨分项重复引用而拒绝。
- `music.sourcePath` 沿用既有类型以少改代码，但模板中应为存储层生成的库内唯一音乐文件路径；`assetHashes.music` 对应该文件。无需为本阶段另建通用音乐数据库。
- revision 初建为 1、每次原 ID 保存加 1；另存新 ID/revision 1。更新请求可带 `expectedRevision` 防两个窗口覆盖彼此；过期时提示重新打开，不静默覆盖。
- 不把原单项预设 ID 当作实际配置。若 UI 允许“从某预设填入”，选择瞬间深拷贝设置，之后编辑/删除原预设均不影响模板。
- 序列化只写五项白名单及受控哈希/元数据，不遍历 App 全部状态。API key、token、连接凭据、原片/稿件/标题/任务 ID/导出状态/媒体 URL 都不进模板；当前阶段仍只保存 Edge 音色与 rate。
- 比例允许值与任务核心保持一致：9:16、16:9、4:3、1:1、3:4。

### 3.2 迁移顺序

1. 所有存储公开方法仍经现有 serial/跨进程锁。内部 read 发现已知 v1 时进入统一迁移；不要只在 UI 的 list 里迁移，也不要在锁内调用另一个会 serial 的公开方法造成死锁。
2. 先校验原 JSON 能解析、v1 必要数组/对象合法。保存原始 Buffer 到 `material-library/backups/library-v1-<时间>-<UUID>.json`，使用排他写入，确保内容与原文件完全一致；备份失败则禁止写新版。
3. 从原对象构建新版，保留 configs/images/fonts、软删除记录和全部旧迁移标记；补 templates 空数组与 defaultTemplateId null。缺 fonts 的合法旧库补空数组。已有资源文件可读取则补 sha256；缺失记录保留并报告，不因丢一个素材而丢整个库。首次补哈希只能冻结当前字节，不能证明迁移前未被外部改动。
4. 用原有临时文件 + rename 原子写 v2；写入/rename 失败原库字节保持不变，备份保留可追溯。新空库直接 v2，无须虚构 v1 备份。
5. 两个新实例并发首次打开只做一次有效迁移；已有 v2 不重复备份。版本未知、损坏或结构不合法时拒绝且不覆盖、不重新初始化；清楚返回错误。
6. 迁移必须先于 main library-list 现有 migrateLegacy/ensureBuiltinPresets 的任何写入，避免备份到已被改变的“v1”。

旧 0.2.0 的 read 会拒绝 v2，因此提升版本也是防止旧程序只认识 configs、绕过模板引用保护的必要措施。正式切换仍需先关闭旧版；分析与开发只能在隔离目录迁移，不能自动拿真实用户库试运行。

## 4. 资源快照、引用与任务哈希

### 4.1 资源保存及引用保护

- 图片/字体沿用现有随机 ID 导入，不原地改写内容；替换素材必须新 ID。rename 只改名称，不改哈希。
- `removeImage` 的使用方合并非删除 configs 与非删除 templates 内的 `subtitle.maskImageId`、`cover.maskImageId`、`cover.ipImageId`；`removeFont` 同时查模板 cover.customFontId。错误消息列模板名和配置名。不要只保护当前默认模板。
- 模板软删除解除其引用；音乐文件暂保留，沿用现有“软删除不物理清理”的保守行为，不新增 GC。删除单项预设不能删除模板音乐/图/字体文件。
- 模板保存 BGM 时，主进程只接受本次可信文件选择、已有库配置或已有模板中的已知来源，不接受任意 renderer 路径。库内生成新文件名并排他复制；文件准备好、哈希正确才写模板 JSON，JSON 保存失败清理本次新文件。不要覆盖任何现有音乐文件。
- 如 BGM 已是可信库内不可变文件且哈希一致，可安全复用；不要仅凭目录前缀或 renderer 的 sourcePath 声称可信。
- 模板保存时、设默认时、套用前均完整验证五项及所有非空资源引用。列表返回每个模板的 `missingAssets`/`invalidAssets`，并区分“文件缺失”和“内容已变化”。失效资源不能静默换同名素材或回退系统字体。
- 默认 ID 指向删除/不存在/缺失资源模板时，显示“默认模板不可用，本次保留空白配置”，不自动挑另一个模板。删除有效默认模板与清空 defaultTemplateId 在同一写入完成，返回取消默认的明确反馈。

### 4.2 任务副本一致性

需求状态要求的不只是“有 hash 字段”。建议在现有任务核心增加向后兼容的可选 `expectedAssetHashes` 输入（role 为 logo/mask/font/music/subtitleMask），保持 assets 路径映射和现有 settingKeys 不变：

1. 模板套用提交后，主进程记住所选资源的预期哈希；手动更换/清除某一素材时同步更换/清除该 role 的预期值，不能继续套用旧 hash。
2. `start-job` 构造请求时复制这些预期值。`task-service.copyAsset` 先取得可信预期值（普通非模板资源在本次冻结时计算），复制后计算目标文件 sha256 并比较。
3. 缺失、源文件与模板 hash 不符、目标副本与预期不符，均在启动媒体/封面后台前失败；不能写个 hash 后仍使用错误文件。失败状态仍按当前 task.json 机制记录。
4. 新任务以可选 `assetHashes` 字段记录实际副本 hash；现有 assets 相对路径及 inputMusic 等格式不变。旧任务缺 hash 仍按旧方式读取，不补写、不批量迁移。不要提前引入 meta.json 或复制原片。
5. 图/字体共享不会影响已生成任务：现有任务仍独立持有资源副本；新阶段只加强复制校验。任务打开、模板编辑和默认调整不能改历史 task.json、封面或副本。

这是需求 `:65` 的小范围实现位置；若只做库中 hash 而不核对任务副本，不应宣称完成资源冻结验收。

## 5. 套用事务与最小 API

### 5.1 存储层

建议新增 `saveTemplate({id?,name,settings,expectedRevision?})`、`removeTemplate(id)`、`setDefaultTemplate(id|null)`、`resolveTemplate(id)`。`list()` 附加 templates/defaultTemplateId/warnings；现有 configs/images/fonts 字段和旧公开接口保留。`resolveTemplate` 是不改当前草稿的纯解析操作，返回规范化五项、revision、资源路径/哈希；普通 Node 后续也能复用，无 Electron 依赖。

存储模板校验调用已有四类 validator，再独立校验比例及模板外层字段。模板名复用 NFKC/大小写重名规则，模板分类内部去重。不要让成套对象混入 TYPES 导致旧过滤、missingAssets 检查或表单默认值误判。

### 5.2 IPC 与界面提交

保留旧 IPC。新增以下等价命名的少量入口即可：

| IPC / preload 方法 | 输入 | 输出/副作用 |
| --- | --- | --- |
| library-save-template | 白名单模板设置、name、id?/expectedRevision? | 保存并返回模板记录；不改当前任务 |
| library-delete-template | id | 软删除，必要时同次取消默认；不改当前草稿 |
| library-set-default-template | id/null | 校验后保存单一默认；不立即套用 |
| library-prepare-template | id、目的 manual/default、当前草稿 epoch | 解析全部资源和音色；返回临时 token、五项 settings、媒体 URL、font bytes、revision；不修改 selected* |
| library-commit-template | token、epoch | 再检查资源、模板 revision/存活、草稿上下文；一次提交所有 selected*，返回已准备完整数据 |
| new-draft | 无素材路径 | 明确开启新的空白会话、递增 epoch，清当前任务关联/素材/平台草稿；普通导航不调用 |

临时 token 只需主进程内每 sender 一个待提交对象，取消、替换或上下文改变即作废，不持久化，不引入数据库事务框架。也可用等价的 resolve + expectedRevision 两步方案，但必须保留“字体加载前无素材副作用”和“过期上下文不能提交”两个性质。

推荐调用顺序：

1. App 捕获本次 draft epoch/revision，设置 applying，禁用冲突的配置编辑、原片选择、生成、打开任务和重复套用。所有方法自身也校验 busy，而非只禁用按钮。
2. prepare 在主进程检查 running/platformBusy/quitting、模板、全部字段、资源 ID/类别/文件/hash、当前可用音色，收集到局部对象。不能逐项设置 selectedMusic 或 selectedMask。
3. renderer 先 `FontFace.load()` 得到尚未替换当前预览的字体对象；失败则丢弃 token，界面与主进程均保留原配置。现有 installPreviewFont 吞掉字体错误并直接改 customFont，不宜原样用作事务准备步骤。
4. commit 再核验 token、epoch、revision 与资源；所有 await 完成后，最后检查上下文未变，然后同步赋值 selectedMusic/Logo/Mask/Font/SubtitleMask 及 hash。关闭/禁用的资源显式赋 null，不遗留旧素材。
5. renderer 在成功返回后无 await 地替换五项 ref、媒体对象与已加载字体；清空 chosenConfigs 的四个来源 ID，重置试听缓存，设置已套用模板名/revision，仅显示成功反馈。稿件、封面标题、原片、平台选择和导出位置不属于这五项，不替换。
6. 任何校验或准备错误均不提交；不能通过四次旧 IPC 后“尽量回滚”，因为回滚也可能失败或覆盖用户新操作。

main 的 epoch 在开始 load-task/new-draft、手动选择或清除素材、生成等可能改变当前草稿上下文的操作前失效。prepare/commit 的最后一次检查必须在所有异步操作之后。renderer 另有 draft revision，覆盖仅本地发生的稿件/比例/手动样式变化。界面锁与两侧版本检查配合，防连续 A/B 套用、打开历史任务以及晚到回调；不依赖 `page==='create'` 作为草稿身份。

## 6. 默认模板与历史防覆盖

建议明确保存当前草稿来源：`newBlank`、`workingDraft`、`historical`，并维护 session epoch/dirty。

- 初次启动：等 App 当前 `onMounted` 的旧 logo/mask/font、音色、库列表初始化全部结束后，仅对同一个尚未编辑的新空白 epoch 尝试默认一次。不能让 get-mask/get-logo 的晚到返回覆盖已套用资源。
- 用户在等待期间输入稿件、选择视频、改比例或样式，则 dirty/epoch 改变，默认结果作废。初始化赋值与用户输入需区分，不能用把整段异步初始化都标为“忽略所有变化”来漏掉真实用户编辑。
- 明确“新建空白任务”才创建新 epoch，再按初次逻辑尝试默认；可用现有创建页标题区域的小按钮实现，不另做页面。重置主进程 selected*、lastFolder 和 platformDrafts，并同步清空界面当前任务/结果关联。
- 侧栏“创建视频”、返回成品、打开素材库、刷新列表、libraryChanged、设置/取消默认均不自动套用。
- 历史任务无论已完成、失败/中断、原片缺失、settings 很少、稿件恰好为空，都属于 historical；即使页面是 create 或删除任务后 currentTaskId 被清空，也不自动变为 newBlank。
- 模板改名/编辑/删除不追改当前已套用草稿；只更新列表/提示。原单项预设编辑也不追改模板草稿。当前正在选用单项的既有行为可保留，模板套用后清 chosenConfigs 阻断关联即可。
- 默认失效明确提示并保持当前配置；不能部分应用能找到的项目。默认自动失败后不要在刷新或网络恢复时突然重试覆盖；用户可手动套用或明确新建。
- 手动套用可以改变当前创建草稿，但不调用 save-platform、写旧 task.json 或修改已导出文件；再次生成仍由现有 runTask 创建新的任务 ID。

## 7. 轻量 UI 实施建议

1. 在现有素材库分类新增“成套模板”，复用 library-grid/card、编辑器 has-preview、保存/另存/删除按钮。卡片显示名称、视频比例、五项摘要、默认标记和资源异常；提供设/取消默认与选用。
2. 新建模板填完整默认五项；编辑器设配音/字幕/BGM/封面/比例五个分项。将原四段表单绑定到 `editingSection` 和 `activeDraft` 别名：普通单项编辑仍读原 draft，成套时读 draft.settings[section]，复用字段/上传/字体/试听逻辑，避免复制一整套表单。
3. 可提供每分项“从已有配置填入”，选择即深拷贝。保存原模板与另存新模板都走同一个存储校验。临时编辑不写原模板；“另存”使用新 ID/revision。
4. 样式面板复用原组件：比例影响视频/字幕示意画幅；封面仍按平台 3:4/9:16 预览，标清封面平台与视频比例，避免把二者误当一个参数。有原片可复用 library-cover-preview；无原片明确“样式示意”。不渲染整段视频。
5. 配音固定示例试听仍走 previewVoice；BGM 用独立 audio，速度和音量均按模板。分别操作，切换分项/模板后停止旧音频。调音色/语速使旧试听失效；voice/font/music 异步请求都用编辑 epoch 检查，复用封面 preview revision 的模式。
6. 创建页在现有配置卡片顶部增加模板选择器和“套用模板”按钮，选择时不立即替换。辅助说明清楚写“五项配置和素材一起替换；保留稿件与原视频”，成功显示名称，失败显示具体原因。无需额外整体视觉方向确认或每次再做权限询问。
7. 保持现有最小 840×650、常规 1300×900、暖色卡片和字体规范；复用正常滚动。模板分项切换不引入新窗口，不调整整站导航。对本阶段新增交互按既有风格实施即可。

关于“当前临时调整另存模板”：需求状态 `:62` 有此语义。可在创建页模板栏提供轻量“保存为模板”并打开同一编辑器；必须由主进程捕获真实 selected* 并归一成库内 ID/可信音乐，不能从 media URL 猜文件或把任务副本路径直接存进模板。如主控认为本次最小交付先采用模板编辑页另存，应在裁决中明确这个范围差异，不能悄然声称已经支持任意创建草稿另存。

## 8. 可执行隔离验证

### 8.1 本次实际完成的检查

在工程目录实际运行：

```powershell
node --test tests/material-library.test.cjs tests/video-selection.test.cjs
```

结果：13 项通过，0 失败/跳过，约 1.19 秒。覆盖现有四类初始化、并发/跨进程写入、旧图片迁移、配置增删改另存、引用保护、字体缺失、未知版本/损坏文件不覆盖及真实视频大小/清除/重选。两套测试均自建临时目录并清理，使用 mock Electron，没有 GUI 和网络。

另实际以只读方式解析 RuntimeLocator：Node `v24.19.0`；Electron、Python、FFmpeg/ffprobe 均解析到本机正常私有运行时。未执行这些 EXE，也没有改变其权限。

未执行新模板功能测试，因为尚未实施；未截图/运行 UI，也未将构建或静态检查当作视觉验收。

### 8.2 必需新增存储与迁移测试

建议 `tests/template-bundles.test.cjs`，使用 `fs.mkdtemp` 的专用根，绝不使用真实 appData：

- v1 合法库（含缺 fonts、软删除记录、旧迁移标记）→v2；原始备份 Buffer 完全相同，配置/资源字节不变；重复与双进程并发迁移不重复或丢写。
- JSON 损坏、未知未来版本、v1 结构非法不覆盖；注入备份失败/rename 失败，验证原 JSON 原样、无已提交模板/默认。
- 五项全字段保存/重启/编辑 revision+1/另存 revision1/重名/删除/设置取消默认。
- 复制预设后改/删四个原预设，模板内容与资源仍原样；同一背景供字幕和封面合法。
- 只有模板在引用时仍禁止删除图/字体；删模板后解除；默认删除与取消默认原子完成。
- 外部 BGM 保存后改变/删除源文件，模板库内音乐仍原样；模板 BGM 丢失、图/字体 hash 改变明确失效；保存失败不留下新媒体文件。
- 模板或嵌套设置携带 apiKey/token/其他未知字段、伪路径/非法 UUID、越界参数明确拒绝。

现有 material-library 测试中“version 2 未知”的断言需随正式升级改为未来版本（例如 99）；不能为了维持这条旧断言让新版本缺少迁移测试。

### 8.3 必需 IPC/任务验证

建议 `tests/template-ipc.test.cjs`，复用 video-selection/job-integration 的 Module._load mock Electron 模式：

- 模板 prepare 不改变当前素材；模拟最后一个字体/音乐失败，后续 start 请求捕获到的五项/资源仍为原值。
- 成功 commit 的五项和五个资源 role 完全匹配，关闭音乐/图/自定义字体时确实清空旧值；不能只断言 renderer 文案。
- 两次延迟 prepare 逆序完成、prepare 后 load-task/new-draft/单项更换，旧 token 全部拒绝；模板在 prepare 后更新或删除也拒绝提交。
- 保存/设默认/list 不改变当前选择；伪造未选择的绝对音乐路径被拒绝。
- 任务源 hash 或复制后 hash 不符时，媒体 runner 调用次数为 0，任务失败且历史文件 hash 不变；正常副本 hash 与记录相同。
- 继续跑现有 job-integration/task-service/headless-core 的合成视频与三平台封面回归；保持原任务兼容与导出结果。

### 8.4 必需隐藏 Electron UI 验证

新建专用 `tests/template-ui-harness.cjs` 后，可用现存启动器启动：

```powershell
npm run build
node desktop/start.cjs tests/template-ui-harness.cjs
```

实现 harness 的关键隔离条件：

- 在 require 正式 main 之前将 appData/documents/temp 指向自建测试根；main `:17` 会重设 userData，所以只传 `--user-data-dir` 不足以隔离。
- 包装测试自己的 BrowserWindow 为 `show:false`；只对该窗口 webContents 执行 DOM 操作和 capturePage，不激活、切换或点击用户工作台。不使用 CUA/浏览器接管。
- mock dialog 只返回合成媒体/测试字体；拦截 shell 避免打开资源管理器。
- 现有 offlineRuntime 仅替换 media，不能单独拿它当“完全离线”：list-voices/preview-voice 还会走真实 voice_service。harness 必须额外替换 voice list 与 preview 为固定列表及合成音频，主动禁止未计划的网络路径。
- 用真实渲染器处理合成媒体、真实字体/蒙版，保留三平台 JPG 与 ffprobe 结果；这部分沿用已有 fixture，不安装依赖。
- 在 1300×900 与 840×650 保存列表、五分项编辑、选择/套用后创建页、默认失效、缺失资源、另存/删除反馈截图至忽略的 `tests/.cache/stage2/`；核对文字可读、控件不截断、正常滚动、预览比例、播放器独立及错误可见。
- 逐项操作并观察真实设置：保存重开、另存、设/取消默认、初次/明确新建自动套用、用户开始编辑后晚到默认作废、历史失败任务恢复、页面往返/刷新不重套、原预设变更不追改、保存失败保留草稿。
- 失败要写实际原因。隐藏窗口无法完成的系统音频可听感验证应单独列缺口，不能据 DOM 有 audio 就声称已听过音色。

测试清理时先验证 resolved absolute root 确为本次生成目录且位于预定测试根内，再递归删除；不复用用户素材库、不读取用户历史任务，证据产物按主控约定保留。

## 9. 涉及模块、备选与回滚

建议改动集中在 `desktop/material-library.cjs`、`desktop/main.cjs`、`desktop/preload.cjs`、`src/MaterialLibrary.vue`、`src/App.vue`，以及任务核心复制哈希小改和对应测试。可提取少量纯设置/资源解析 helper，避免引入新状态库或模板服务进程。打包当前已包含 desktop/**，新纯 Node helper 放该树即可纳入，仍需构建验证。

备选与代价：

- 继续 version1 加字段：代码少，但旧程序能绕过模板引用保护，且需求明确备份/新版切换，不推荐。
- 单独 templates.json：能避免改原 version，但默认、资源引用与多文件写入事务复杂，且旧客户端仍可删除被引用素材，不推荐。
- 四个旧选用入口逐个调用：最省表面代码，但出现半套用、旧预设删除后无法套用和资源/界面不同步，不满足验收。
- 每模板复制全部图/字体：隔离直观，文件与导入/清理逻辑重复；现有 immutable ID + 扩展引用保护已足够，建议只管理目前仍是外部路径的 BGM。

主要风险是首次迁移写用户数据、旧进程并行、跨 IPC/字体异步回写，以及“只更新 ref、后台仍用旧素材”。上述备份、版本门禁、准备/提交、epoch 和请求级验证分别覆盖这些风险。不得把“锁住 JSON”误当“锁住用户草稿”。

回滚：实现前保留当前本地检查点；开发数据全部隔离。正式切换失败需先关闭全部写入实例，保存当前 v2 及媒体文件，再从原始 v1 备份恢复给旧程序；降回旧版会暂时看不到 v2 新模板及后续配置改动，不能直接用 v1 覆盖 v2 且丢弃它。旧任务无需回滚迁移，因为本方案不批量写它们。不得删除原片、历史任务或备份来“清理”测试。

## 10. 交给裁决的明确事项

1. 推荐 v2 同库迁移、模板独立五项快照+revision、图片/字体共用 ID 扩展引用保护、BGM 管理副本和 hash。
2. 推荐轻量两步套用而非旧单项串行 IPC；任何 prepare/字体失败或草稿 epoch 过期都不得提交。
3. 默认只挂两处新空白入口；必须等初始旧素材恢复完成，刷新/导航/历史加载不触发。
4. 需求含任务副本 hash 校验，需小改现有 task-service，并保持旧 task.json 读取兼容；不延伸到阶段 4 的归档/meta。
5. UI 直接扩展现有组件与风格；独立测试必须运行隔离隐藏窗口并截图。当前只完成了源码调查和 13 项旧基线测试，不声称阶段 2 已实现或验收。
