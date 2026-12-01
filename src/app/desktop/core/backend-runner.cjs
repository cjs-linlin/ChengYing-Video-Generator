const { spawn, execFile } = require('node:child_process');
const path = require('node:path');

function abortError() { const error = new Error('任务已取消'); error.name = 'AbortError'; error.code = 'ABORT_ERR'; return error; }
function throwIfAborted(signal) { if (signal?.aborted) throw abortError(); }
function notify(onProgress, value) {
  try { const result = onProgress?.(value); result?.catch?.(() => {}); } catch { /* A closed view cannot change the job result. */ }
}

async function runBackend(spec, { signal, onProgress, input, timeoutMs = 0 } = {}) {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    let child, stdout = '', stderr = '', startupError, inputError, forcedError, killing, finished = false, timer;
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
    try { child = spawn(command, args, { env: spec.env || process.env, cwd: spec.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (error) { reject(error); return; }
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', value => { stdout += value; });
    child.stderr.on('data', value => { stderr += value; notify(onProgress, value); });
    child.stdin.on('error', error => { inputError = error; });
    child.on('error', error => { startupError = error; });
    child.on('close', async code => {
      if (finished) return;
      await killing;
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
