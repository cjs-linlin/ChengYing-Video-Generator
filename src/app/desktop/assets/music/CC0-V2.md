# 内置 V2 背景音乐授权

`manifest-v2.json` 所列六首短循环纯音乐，旋律、合成音色及打击乐全部由本项目的确定性脚本原创生成，不含第三方采样或录音。六首作品及录音在此按 **CC0 1.0 Universal** 贡献至公有领域；可在短视频、商业宣传及软件中使用、修改与分发，无需署名。旧版三个音轨不在此新增授权范围。

生成源：`tools/create-builtin-music-v2.py` 及 `tools/create-builtin-music.py`。未使用 Pixabay/FreePD 的第三方录音，不存在将其二次打包为素材库的授权歧义。

CC0 官方法律文本：https://creativecommons.org/publicdomain/zero/1.0/legalcode.en

每首实际 SHA-256、BPM、长度、响度与峰值见 manifest。以 -20 LUFS 为目标统一响度，默认混音音量 15%，默认尾部淡出 1.5 秒，可关闭。
