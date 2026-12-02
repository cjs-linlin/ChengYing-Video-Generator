# 阶段5局部修复：内置标题字体与封面渲染

2026-12-02，`feat/ui-stage5-production`。按用户8项局部修复中的第8项及随后追加的第3项实施。保留现有未提交成果，不安装系统字体、不安装依赖、不提交或合并。素材库文件及其原数量测试已于本轮字体检查点释放给主控，后续音乐/TTS改动由主控继续。

## 字体来源、许可与资产

五款均是官方原始字体，未子集化、转换或改写内部名称；合计字体文件36,129,260字节，含许可证、独立版权说明及manifest的目录共36,158,541字节。默认选择得意黑。Noto是与思源同源的Google字体，界面明确称“Noto黑体 · 特黑”，不误标为Adobe原版思源。

| ID | 展示名称 | 官方原文件/版本 | 官方许可 |
| --- | --- | --- | --- |
| `builtin-smiley-sans` | 得意黑 | [作者发行包v2.0.1](https://github.com/atelier-anchor/smiley-sans/releases/download/v2.0.1/smiley-sans-v2.0.1.zip)，SmileySans-Oblique.ttf | [作者OFL](https://github.com/atelier-anchor/smiley-sans/blob/v2.0.1/LICENSE) |
| `builtin-noto-sans-sc-black` | Noto黑体 · 特黑 | [官方Noto CJK静态Black OTF](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Black.otf)，字体版本2.004 | [官方Sans许可](https://github.com/notofonts/noto-cjk/blob/f8d157532fbfaeda587e826d4cd5b21a49186f7c/Sans/LICENSE) |
| `builtin-ma-shan-zheng` | 马善政楷书 | [Google官方TTF](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/mashanzheng/MaShanZheng-Regular.ttf)，2.003 | [Google官方OFL](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/mashanzheng/OFL.txt) |
| `builtin-zcool-kuaile` | 站酷快乐体 | [Google官方TTF](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/zcoolkuaile/ZCOOLKuaiLe-Regular.ttf)，2.001 | [Google官方OFL](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/zcoolkuaile/OFL.txt) |
| `builtin-zcool-qingke-huangyou` | 站酷庆科黄油体 | [Google官方TTF](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/zcoolqingkehuangyou/ZCOOLQingKeHuangYou-Regular.ttf)，1.000 | [Google官方OFL](https://github.com/google/fonts/blob/38f49ace70adb7c6cfa5953562eba3fd59a01cb7/ofl/zcoolqingkehuangyou/OFL.txt) |

以上官方许可均为SIL OFL 1.1，允许字体随软件捆绑和分发；需保留版权及许可，不将字体单独售卖，修改版须遵守保留字体名称等条件。本轮保留未经修改的原文件、各自OFL.txt及从字体name表提取的COPYRIGHT.txt。核验来自上述官方一手来源，未采用第三方字体站的授权宣传。

[manifest.json](../../src/app/desktop/assets/fonts/manifest.json)记录固定发行版本/仓库提交、源URL、每个原字体的size/SHA-256、许可URL/SHA-256、版权说明/SHA-256；得意黑还记录整个官方ZIP的SHA-256。所有本地摘要在独立测试中实际核对。该目录已被现有electron-builder的`desktop/**`包含；本轮未另做安装包验证。

## Node与前端接线合同

入口：[desktop/cover-fonts.cjs](../../src/app/desktop/cover-fonts.cjs)。

```js
DEFAULT_COVER_FONT // 'builtin-smiley-sans'
BUILTIN_COVER_FONTS // 固定顺序5项描述，含id/name/family/weight/sha256/builtin
COVER_FONT_IDS // 内置ID在前，继续包含原系统字体ID及custom
isBuiltinCoverFont(id) // boolean
await listBuiltinCoverFonts({withBytes:false}) // 默认仅描述，不传36MB字节
await readBuiltinCoverFont(id) // 描述+绝对file/许可路径+原始Buffer bytes
await listBuiltinCoverFonts({withBytes:true}) // 必要时一次读取全部
```

读取原字节时验证字体、许可摘要和普通路径；拒绝未知ID/路径穿越。主控在`list-cover-fonts`把内置排在系统字体前，按需通过受控ID取字节，前端用FontFace加载。不要把内置ID伪装成上传字体UUID，也不把FontFace加载操作误设为`titleFont='custom'`。旧系统字体ID继续有效，自定义上传机制保留。前端与Python都从同一manifest选中相同原文件。

`material-library`新空白配置的titleFont使用默认内置ID；已有配置/模板保存的Microsoft YaHei、SimHei等显式值不迁移或覆盖。`template-resolver`无需为本项另改行为，仍显式应用已保存模板，基础新建配置才取得新默认。测试涵盖旧系统字体保存、真实上传字体读回、空白新建默认。

Python入口：[platform_assets.py](../../src/app/platform_assets.py)的`builtin_font_path(id)`，验证原字体SHA后交给Pillow。开发目录读取`desktop/assets/fonts`；冻结进程另支持现有resources/app/desktop路径，必要时主控可设置仅后台读取的`STUDIO_COVER_FONT_ROOT`。未知或损坏内置字体明确报错，不静默换系统字体。旧平台记录缺字体字段时仍沿历史入口的系统字体缺省；新任务由完整新配置显式指定得意黑。

## 封面样式与预设

新空白默认是`titleColor:'#FFFFFF'`、`titleWeight:'bold'`、`titleOutline:true`和得意黑；原默认字号84、位置及蒙版设置保持。Pillow深色字配白描边、浅色字配黑描边，白/黄字得到黑描边。字形实际边界连同描边纳入约8%的左右安全区，自动换行/缩小，仍拒绝无法完整放下的超长标题。最大字号/三行在顶部或底部布局时，按整个字形块的真实上下边界回移，避免旧算法把首行裁到画面外。修正粗描边覆盖双色效果的问题，效果偏移保持大于实际描边宽度。

新增三套cover-only预设，稳定UUID如下：

| ID尾号 | 名称 | 主要参数 |
| --- | --- | --- |
| `d570580a-1d57-4bea-bdb2-a31f110a0001` | 白字黑描边 · 高反差标题 | 白字、bold/outline、104px、无白色蒙版 |
| `d570580a-1d57-4bea-bdb2-a31f110a0002` | 醒目黄字 · 黑描边标题 | `#FFE45C`、bold/outline、104px、无白色蒙版 |
| `d570580a-1d57-4bea-bdb2-a31f110a0003` | 简约居中 · 大字标题 | 白字、bold/outline、124px、居中、无白色蒙版 |

使用`migrations.builtinContrastCoverV1`，不重跑已有builtinPresetsV1，不覆盖旧项；同ID/同名包含已软删除记录都会尊重，用户删除后不重新加回。旧隔离库可正常追加这三套，新库在原16项之外增加3项。后续音乐新增导致总数再变化时由主控按实际口径更新测试，不把本字体检查点19项当永久数量。

IP图不增logoShape字段。`circle_logo`按原图中心等比cover裁剪为圆形，保留透明度，再加直径约3.5%的白边；实际封面渲染统一采用该形状。旧已生成JPG不重写，用户再次保存封面时才采用当前渲染。前端用同样的圆形/object-fit:cover/白边表现，由主控集成。

## 实际验证

- Node字体、素材库与模板检查点：34/34通过。命令：`node --test tests/builtin-cover-fonts.test.cjs tests/material-library.test.cjs tests/template-library.test.cjs tests/template-resolver.test.cjs`。已同步新增3套导致的原数量断言，保留删除、并发初始化和幂等保护。
- Python封面相关回归最终20/20通过：`tests.test_builtin_cover_fonts tests.test_cover_fonts tests.test_stage3_cover_sources tests.test_platform_assets`，其中字体专项4项。覆盖最大字号顶部/底部三行、左右安全区和默认高反差的实际图像。
- 每款真实cmap均覆盖3755个GB2312一级常用汉字；不声称覆盖所有生僻字或emoji。五字体实际Pillow封面输出均不同，原系统字体封面仍能生成，自定义原字节读回一致。
- 默认白字与黑描边均有实际像素；1080宽成片标题安全边距核验通过。圆形头像边角alpha=0、白边为实白、中心内容保持等比裁剪。
- 字体专项最终自有根：`src/app/tests/.cache/builtin-cover-fonts/python-194513e2-bb6b-424b-be9c-6810de82d773/`。已实际打开检查五字体字形比较、默认白字黑描边/圆形头像及最大字号顶部标题产物：字形可辨、完整三行标题未截边，头像呈圆形白边。此为真实Pillow产物，不是UI截图；桌面界面六项自检及缩放交由主控集成验证。本角色未控制用户桌面。

本角色未修改main/preload/App/StageEditor或CSS。material-library及其旧数量测试已移交主控后不再并行写；Python、字体资产、字体专项测试与本记录完成后交付主控独立复核。
