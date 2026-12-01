"""Resolve tools passed by the desktop runtime, with a direct-CLI PATH fallback."""
import os
import shutil
from pathlib import Path


def tool_path(name):
    if name not in ('ffmpeg', 'ffprobe'):
        raise ValueError(f'不支持的工具：{name}')
    variable = f'STUDIO_{name.upper()}_PATH'
    if variable in os.environ:
        candidate = Path(os.environ[variable])
        if not candidate.is_absolute() or not candidate.is_file():
            raise ValueError(f'{name} 路径无效，{variable} 必须指向存在的绝对文件路径')
    else:
        found = shutil.which(name)
        if not found:
            raise FileNotFoundError(f'找不到 {name}，请配置 {variable} 或系统 PATH')
        candidate = Path(found)
        if not candidate.is_file():
            raise FileNotFoundError(f'{name} 路径无效：{found}')
    return str(candidate.resolve())
