const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { timed, backendTimingEnv, backendRecord, PREFIX } = require('./performance-timing.cjs');

const execFileAsync = promisify(execFile);

function abortError() { const error = new Error('任务已取消'); error.name = 'AbortError'; error.code = 'ABORT_ERR'; return error; }
function throwIfAborted(signal) { if (signal?.aborted) throw abortError(); }
function notify(onProgress, value) {
  try { const result = onProgress?.(value); result?.catch?.(() => {}); } catch { /* A closed view cannot change the job result. */ }
}
// A Windows venv `Scripts\python.exe` is a redirector that re-launches the base
// interpreter as a child process. Spawn the base interpreter directly with the
// documented launcher marker instead, so the backend is our own direct child and
// the process tree stays attached to the PID we supervise (and can reap).
function directTarget(command, env) {
  if (process.platform !== 'win32' || !/^pythonw?\.exe$/i.test(path.basename(command))) return null;
  const scripts = path.dirname(command), root = path.dirname(scripts);
  if (path.basename(scripts).toLowerCase() !== 'scripts') return null;
  try {
    const cfg = fs.readFileSync(path.join(root, 'pyvenv.cfg'), 'utf8');
    const value = key => { const line = cfg.split(/\r?\n/).find(row => new RegExp(`^\\s*${key}\\s*=`, 'i').test(row)); return line ? line.slice(line.indexOf('=') + 1).trim() : ''; };
    const home = value('home');
    const base = value('executable') || (home ? path.join(home, 'python.exe') : '');
    if (!base || !path.isAbsolute(base) || !fs.statSync(base, { throwIfNoEntry: false })?.isFile()) return null;
    return { command: base, env: { ...env, VIRTUAL_ENV: root, __PYVENV_LAUNCHER__: env.__PYVENV_LAUNCHER__ || command } };
  } catch { return null; }
}

function backendOperation(spec) {
  const names = { 'narration_prepare.py':'narration', 'multistage_media.py':'stage-media', 'media_prototype.py':'media', 'platform_assets.py':'platform', 'voice_service.py':'voice', 'neutral_audio.py':'neutral-audio' };
  const first = path.basename(String(spec.args?.[0] || ''));
  const kind = names[first] || (['narration','stage-media','media','platform','voice','font','neutral-audio'].includes(first) ? first : /ffprobe/i.test(path.basename(spec.command)) ? 'ffprobe' : 'other');
  return 'backend.' + kind;
}
// The former PowerShell/.NET wrapper assigned every backend to a Job Object so a
// parent's exit or a cancel also ended its descendants. Security software flags
// PowerShell + Add-Type + CreateProcess as suspicious and blocks it, so the
// backend is now spawned directly. On cancel the live tree is still ended with
// taskkill /T. When a parent exits by itself while its stdio pipes stay open, a
// descendant outlived it: only then (rare) enumerate and terminate those children.
async function reapDescendants(system, pid) {
  if (!pid) return;
  try {
    // One full snapshot is much faster than a WMI `where ParentProcessId=` query;
    // walk the parent map to collect every descendant of the exited backend.
    const { stdout } = await execFileAsync(path.join(system, 'wbem', 'wmic.exe'), ['process', 'get', 'ProcessId,ParentProcessId', '/format:csv'], { windowsHide: true, timeout: 10000 });
    const lines = String(stdout).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const header = (lines.shift() || '').split(',').map(name => name.trim().toLowerCase());
    const pidAt = header.indexOf('processid'), parentAt = header.indexOf('parentprocessid');
    if (pidAt < 0 || parentAt < 0) return;
    const children = new Map();
    for (const line of lines) {
      const columns = line.split(',');
      const child = Number(columns[pidAt]), parent = Number(columns[parentAt]);
      if (!child || child === pid || !Number.isFinite(parent)) continue;
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(child);
    }
    const descendants = [], queue = [pid], seen = new Set([pid]);
    while (queue.length) {
      for (const child of children.get(queue.shift()) || []) {
        if (seen.has(child)) continue;
        seen.add(child); descendants.push(child); queue.push(child);
      }
    }
    for (const id of descendants) {
      try { process.kill(id, 'SIGKILL'); } catch { /* Already exited. */ }
    }
  } catch { /* WMI unavailable; a later taskkill/abort still covers live backends. */ }
}
async function runBackend(spec, options = {}) {
  return timed(backendOperation(spec), {}, () => runBackendOwned(spec, options));
}
async function runBackendOwned(spec, { signal, onProgress, input, timeoutMs = 0 } = {}) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    let child, stdout = '', stderr = '', stderrPending = '', startupError, inputError, forcedError, killing, finished = false, timer, lingerTimer;
    const stderrLine = line => {
      if (line.startsWith(PREFIX)) {
        try { backendRecord(JSON.parse(line.slice(PREFIX.length))); return; } catch { /* Preserve malformed diagnostics as ordinary stderr. */ }
      }
      stderr += line; notify(onProgress, line);
    };
    const system = path.join(process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows', 'System32');
    const stop = () => {
      if (finished || killing || !child?.pid) return;
      if (process.platform === 'win32') {
        killing = new Promise(done => execFile(path.join(system, 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, timeout: 15000 }, error => {
          if (error && child.exitCode === null) {
            notify(onProgress, `终止后台进程树未成功，正在重试：${error.message}`);
            try { if (!child.kill('SIGKILL')) throw new Error('后台尚未关闭'); }
            catch (fallback) { forcedError.cause = fallback; forcedError.message += `；终止后台失败：${error.message}；${fallback.message}`; notify(onProgress, forcedError.message + '。正在等待后台关闭。'); }
          }
          done();
        }));
      } else { child.kill('SIGTERM'); killing = Promise.resolve(); }
    };
    const onAbort = () => { forcedError ||= abortError(); stop(); };
    const cleanup = () => { finished = true; clearTimeout(timer); clearTimeout(lingerTimer); signal?.removeEventListener('abort', onAbort); };
    const env = { ...(spec.env || process.env), ...backendTimingEnv() };
    const direct = directTarget(spec.command, env);
    try { child = spawn(direct ? direct.command : spec.command, spec.args || [], { env: direct ? direct.env : env, cwd: spec.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (error) { reject(error); return; }
    child.on('exit', () => {
      if (finished || killing || process.platform !== 'win32' || !child.pid) return;
      // Give normal descendants nothing to clean: if 'close' arrives quickly the
      // pipes belonged to the backend itself. Otherwise reap what outlived it.
      lingerTimer = setTimeout(() => { if (!finished && !killing) reapDescendants(system, child.pid).catch(() => {}); }, 150);
    });
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', value => { stdout += value; });
    child.stderr.on('data', value => {
      stderrPending += value;
      let index;
      while ((index = stderrPending.indexOf('\n')) >= 0) { const line = stderrPending.slice(0, index + 1); stderrPending = stderrPending.slice(index + 1); stderrLine(line); }
      // Ordinary progress without a newline must remain responsive. Only hold a
      // possible telemetry prefix/record until its complete line arrives.
      if (stderrPending && !PREFIX.startsWith(stderrPending) && !stderrPending.startsWith(PREFIX)) { stderrLine(stderrPending); stderrPending = ''; }
    });
    child.stdin.on('error', error => { inputError = error; });
    child.on('error', error => { startupError = error; });
    child.on('close', async code => {
      if (finished) return;
      await killing;
      if (stderrPending) { stderrLine(stderrPending); stderrPending = ''; }
      cleanup();
      if (forcedError) return reject(forcedError);
      if (startupError) return reject(startupError);
      if (code !== 0) { const error = new Error(stderr.trim() || `后台执行失败（退出码 ${code}）`); error.code = 'BACKEND_FAILED'; error.exitCode = code; return reject(error); }
      if (inputError) return reject(inputError);
      resolve(stdout);
    });
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
    if (timeoutMs > 0) timer = setTimeout(() => { forcedError = new Error('后台处理超时'); forcedError.code = 'BACKEND_TIMEOUT'; stop(); }, timeoutMs);
    try { child.stdin.end(input === undefined ? undefined : Buffer.isBuffer(input) || typeof input === 'string' ? input : JSON.stringify(input)); }
    catch (error) { inputError = error; }
  });
}

module.exports = { runBackend, abortError, throwIfAborted, notify };
