"""Finite, isolated descendant used to check cancellation after its parent exits."""
import os
import subprocess
import sys
import time
from pathlib import Path

marker = Path(sys.argv[1])
if len(sys.argv) == 2:
    subprocess.Popen([sys.executable, __file__, str(marker), 'child'], stdin=subprocess.DEVNULL)
    print('parent:' + str(os.getpid()), file=sys.stderr, flush=True)
    time.sleep(.5)
else:
    print('descendant:' + str(os.getpid()), file=sys.stderr, flush=True)
    for n in range(150):
        marker.write_text(str(n), encoding='utf-8')
        time.sleep(.1)
