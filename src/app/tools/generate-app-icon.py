"""Compatibility entry: render the approved SVG with the existing Electron."""
from pathlib import Path
import subprocess

if __name__ == '__main__':
    subprocess.run(['node', str(Path(__file__).with_suffix('.cjs'))], check=True)
