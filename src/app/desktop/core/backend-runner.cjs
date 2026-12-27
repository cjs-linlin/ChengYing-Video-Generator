const { spawn, execFile } = require('node:child_process');
const path = require('node:path');
const { timed, backendTimingEnv, backendRecord, PREFIX } = require('./performance-timing.cjs');

function abortError() { const error = new Error('任务已取消'); error.name = 'AbortError'; error.code = 'ABORT_ERR'; return error; }
function throwIfAborted(signal) { if (signal?.aborted) throw abortError(); }
function notify(onProgress, value) {
  try { const result = onProgress?.(value); result?.catch?.(() => {}); } catch { /* A closed view cannot change the job result. */ }
}

function backendOperation(spec) {
  const names = { 'narration_prepare.py':'narration', 'multistage_media.py':'stage-media', 'media_prototype.py':'media', 'platform_assets.py':'platform', 'voice_service.py':'voice', 'neutral_audio.py':'neutral-audio' };
  const first = path.basename(String(spec.args?.[0] || ''));
  const kind = names[first] || (['narration','stage-media','media','platform','voice','font','neutral-audio'].includes(first) ? first : /ffprobe/i.test(path.basename(spec.command)) ? 'ffprobe' : 'other');
  return 'backend.' + kind;
}
async function runBackend(spec, options = {}) {
  return timed(backendOperation(spec), {}, () => runBackendOwned(spec, options));
}
async function runBackendOwned(spec, { signal, onProgress, input, timeoutMs = 0 } = {}) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    let child, stdout = '', stderr = '', stderrPending = '', startupError, inputError, forcedError, killing, finished = false, timer;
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
    const cleanup = () => { finished = true; clearTimeout(timer); signal?.removeEventListener('abort', onAbort); };
    let command = spec.command, args = spec.args || [];
    if (process.platform === 'win32') {
      const payload = Buffer.from(JSON.stringify({ command, args }), 'utf8').toString('base64');
      command = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      args = ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'run-owned-backend.ps1'), '-Payload', payload];
    }
    try { child = spawn(command, args, { env: { ...(spec.env || process.env), ...backendTimingEnv() }, cwd: spec.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (error) { reject(error); return; }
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
