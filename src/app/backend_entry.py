"""Single backend entry for a frozen desktop distribution."""
import asyncio
import sys

import media_prototype
import platform_assets
import voice_service
import font_service
import narration_prepare
import multistage_media
import neutral_audio


def main():
    # Frozen Windows builds do not reliably honor Python encoding environment
    # variables. Electron reads stdout/stderr as UTF-8.
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, 'reconfigure'):
            stream.reconfigure(encoding='utf-8', errors='backslashreplace')
    if len(sys.argv) < 2:
        raise ValueError('缺少后台操作类型')
    action = sys.argv.pop(1)
    if action == 'media':
        media_prototype.main()
    elif action == 'platform':
        platform_assets.main()
    elif action == 'voice':
        asyncio.run(voice_service.main())
    elif action == 'font':
        font_service.main()
    elif action == 'narration':
        narration_prepare.main()
    elif action == 'stage-media':
        multistage_media.main()
    elif action == 'neutral-audio':
        neutral_audio.main()
    else:
        raise ValueError('未知后台操作类型')


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print(f'处理失败：{exc}', file=sys.stderr)
        sys.exit(1)
