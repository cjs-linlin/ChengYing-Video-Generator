"""Windows-only owned-process cancellation/resource evidence; no UI control."""
import ctypes
from ctypes import wintypes
import json
import subprocess
import sys
import time
import uuid
from pathlib import Path

from stage6_media_fixture import make_fixture, make_plan


class ProcessEntry(ctypes.Structure):
    _fields_ = [('dwSize', wintypes.DWORD), ('cntUsage', wintypes.DWORD), ('pid', wintypes.DWORD),
                ('heap', ctypes.c_void_p), ('module', wintypes.DWORD), ('threads', wintypes.DWORD),
                ('parent', wintypes.DWORD), ('priority', wintypes.LONG), ('flags', wintypes.DWORD),
                ('exe', wintypes.WCHAR * 260)]


class Memory(ctypes.Structure):
    _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD),
                *[(name, ctypes.c_size_t) for name in ('PeakWorkingSetSize', 'WorkingSetSize', 'QuotaPeakPagedPoolUsage',
                    'QuotaPagedPoolUsage', 'QuotaPeakNonPagedPoolUsage', 'QuotaNonPagedPoolUsage', 'PagefileUsage', 'PeakPagefileUsage')]]


kernel = ctypes.WinDLL('kernel32', use_last_error=True)
kernel.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
kernel.OpenProcess.restype = wintypes.HANDLE
kernel.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
kernel.CloseHandle.argtypes = (wintypes.HANDLE,)
kernel.Process32FirstW.argtypes = (wintypes.HANDLE, ctypes.POINTER(ProcessEntry))
kernel.Process32NextW.argtypes = (wintypes.HANDLE, ctypes.POINTER(ProcessEntry))
kernel.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
psapi = ctypes.WinDLL('psapi', use_last_error=True)
psapi.GetProcessMemoryInfo.argtypes = (wintypes.HANDLE, ctypes.POINTER(Memory), wintypes.DWORD)


def descendants(parent):
    handle = kernel.CreateToolhelp32Snapshot(2, 0)
    entry = ProcessEntry()
    entry.dwSize = ctypes.sizeof(entry)
    pairs = []
    success = kernel.Process32FirstW(handle, ctypes.byref(entry))
    while success:
        pairs.append((entry.pid, entry.parent, entry.exe))
        success = kernel.Process32NextW(handle, ctypes.byref(entry))
    kernel.CloseHandle(handle)
    result = {parent}
    while True:
        found = {pid for pid, ancestor, _ in pairs if ancestor in result}
        if found <= result:
            break
        result |= found
    return [(pid, exe) for pid, _, exe in pairs if pid in result]


def facts(pid):
    handle = kernel.OpenProcess(0x1000 | 0x10 | 0x100000, False, pid)
    if not handle:
        return False, 0
    alive = kernel.WaitForSingleObject(handle, 0) == 258
    memory = Memory()
    memory.cb = ctypes.sizeof(memory)
    psapi.GetProcessMemoryInfo(handle, ctypes.byref(memory), memory.cb)
    kernel.CloseHandle(handle)
    return alive, memory.WorkingSetSize


def main():
    root = Path(__file__).resolve().parent / '.cache' / 'stage6' / str(uuid.uuid4())
    stages, music = make_fixture(root / 'fixture', (480001,) * 4)
    plan = make_plan(stages, fps=60, resolution='2160p', aspect='9:16', music=music)
    plan_file = root / 'plan.json'
    plan_file.write_text(json.dumps(plan, ensure_ascii=False), encoding='utf-8')
    app = Path(__file__).resolve().parents[1]
    command = [sys.executable, str(app / 'multistage_media.py'), '--plan', str(plan_file), '--output', str(root / 'cancelled-output')]
    process = subprocess.Popen(command, cwd=app, stdout=subprocess.PIPE, stderr=subprocess.PIPE, creationflags=subprocess.CREATE_NO_WINDOW)
    start = time.monotonic()
    observed, memory_peak, snapshots, encoding_start = {}, 0, [], None
    while time.monotonic() - start < 30:
        current = descendants(process.pid)
        for pid, exe in current:
            observed[pid] = exe
        memory = sum(facts(pid)[1] for pid, _ in current)
        memory_peak = max(memory_peak, memory)
        snapshots.append({'seconds': time.monotonic() - start, 'working_set_bytes': memory, 'processes': current})
        if encoding_start is None and (root / 'cancelled-output' / 'core-000.mp4').exists():
            encoding_start = time.monotonic()
        if encoding_start is not None and time.monotonic() - encoding_start >= 1.5:
            break
        if process.poll() is not None:
            raise AssertionError('Long 4K fixture completed before cancellation could be exercised')
        time.sleep(.1)
    assert encoding_start is not None, 'No 4K core encoder started within 30 seconds'
    cancel_start = time.monotonic()
    kill = subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
    (root / 'taskkill.json').write_text(json.dumps({'pid': process.pid, 'returncode': kill.returncode,
        'stdout': kill.stdout.decode(errors='replace'), 'stderr': kill.stderr.decode(errors='replace'), 'observed': observed}, indent=2), encoding='utf-8')
    stdout, stderr = process.communicate(timeout=10)
    while True:
        alive = [pid for pid in observed if facts(pid)[0]]
        if not alive or time.monotonic() - cancel_start > 5:
            break
        time.sleep(.05)
    elapsed = time.monotonic() - cancel_start
    assert kill.returncode == 0 and not alive, (kill.stderr, alive)
    assert not (root / 'cancelled-output' / 'report.json').exists()
    (root / 'stdout.txt').write_bytes(stdout)
    (root / 'stderr.txt').write_bytes(stderr)
    report = {'command': command, 'controlled_backend_pid': process.pid, 'observed_owned_processes': observed,
              'peak_tree_working_set_bytes': memory_peak, 'cancel_seconds': elapsed, 'exit_code': process.returncode,
              'alive_after_cancel': alive, 'snapshots': snapshots, 'partial_output_not_completed': True,
              'cancelled_during_4k_core_encoding': True}
    (root / 'cancellation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'root': str(root), 'peak_mib': memory_peak / 1024**2, 'cancel_seconds': elapsed, 'alive': alive}))


if __name__ == '__main__':
    main()
