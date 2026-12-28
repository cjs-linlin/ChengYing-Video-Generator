const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { runBackend } = require('../desktop/core/backend-runner.cjs');

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'studio-runtime-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bin = path.join(root, '工具 空格');
  await fs.mkdir(bin);
  for (const name of ['ffmpeg', 'ffprobe']) await fs.writeFile(path.join(bin, name + (process.platform === 'win32' ? '.exe' : '')), 'fixture');
  const python = path.join(root, '.venv', 'Scripts', 'python.exe');
  await fs.mkdir(path.dirname(python), { recursive: true }); await fs.writeFile(python, 'fixture');
  for (const name of ['media_prototype.py', 'voice_service.py', 'narration_prepare.py', 'multistage_media.py', 'neutral_audio.py']) await fs.writeFile(path.join(root, name), '# fixture');
  return { root, bin, python };
}

test('工具和开发后台解析为绝对路径，显式配置优先且不依赖 cwd', async t => {
  const f = await fixture(t);
  const runtime = createRuntimeLocator({ appRoot: f.root, env: { PATH: '' }, ffmpegPath: path.join(f.bin, 'ffmpeg.exe'), ffprobePath: path.join(f.bin, 'ffprobe.exe') });
  assert.equal(runtime.tool('ffmpeg'), path.join(f.bin, 'ffmpeg.exe'));
  const command = runtime.backend('media', ['--video', path.join(f.root, '原片.mp4')]);
  assert.equal(command.command, f.python);
  assert.equal(command.args[0], path.join(f.root, 'media_prototype.py'));
  assert.equal(command.cwd, f.root);
  assert.equal(command.env.STUDIO_FFMPEG_PATH, runtime.tool('ffmpeg'));
  assert.equal(command.env.STUDIO_FFPROBE_PATH, runtime.tool('ffprobe'));
  assert.equal(command.env.PYTHONUTF8, '1');
});

test('PATH/本地配置可定位工具；无效显式覆盖不能静默回退', async t => {
  const f = await fixture(t);
  const runtime = createRuntimeLocator({ appRoot: f.root, env: { PATH: f.bin } });
  assert.equal(runtime.tool('ffmpeg'), path.join(f.bin, 'ffmpeg.exe'));
  await fs.writeFile(path.join(f.root, 'runtime.local.json'), JSON.stringify({ ffmpegPath: path.join(f.bin, 'ffmpeg.exe'), ffprobePath: path.join(f.bin, 'ffprobe.exe') }));
  assert.equal(createRuntimeLocator({ appRoot: f.root, env: { PATH: '' } }).tool('ffprobe'), path.join(f.bin, 'ffprobe.exe'));
  assert.throws(() => createRuntimeLocator({ appRoot: f.root, ffprobePath: path.join(f.root, 'missing.exe'), env: { PATH: f.bin } }).backend('media'), /ffprobe/);
  assert.throws(() => createRuntimeLocator({ appRoot: f.root, ffmpegPath: path.join(f.root, 'missing.exe'), env: { PATH: f.bin } }).tool('ffmpeg'), /ffmpeg|FFmpeg/);
  assert.throws(() => createRuntimeLocator({ appRoot: f.root, ffmpegPath: 'relative.exe' }).tool('ffmpeg'), /绝对/);
});

test('语音后台不提前要求 FFmpeg，已退役封面/字体动作被拒绝，冻结后台保留 action 前缀', async t => {
  const f = await fixture(t);
  const runtime = createRuntimeLocator({ appRoot: f.root, env: { PATH: '' } });
  assert.equal(runtime.backend('voice', ['list']).command, f.python);
  assert.throws(() => runtime.backend('media', []), /ffmpeg|FFmpeg/);
  assert.throws(() => runtime.backend('font', ['--font', '字体.ttf']), /未知后台操作类型/);
  assert.throws(() => runtime.backend('platform', ['--folder', 'x']), /未知后台操作类型/);
  const resources = path.join(f.root, 'resources');
  await fs.mkdir(path.join(resources, 'backend'), { recursive: true });
  await fs.writeFile(path.join(resources, 'backend', 'studio-backend.exe'), 'fixture');
  const packaged = createRuntimeLocator({ appRoot: f.root, resourcesPath: resources, isPackaged: true, env: { PATH: '' } });
  assert.deepEqual(packaged.backend('voice', ['list']).args, ['voice', 'list']);
});

const nodeCommand = source => ({ command: process.execPath, args: ['-e', source], env: process.env });

test('本地配置可指定桌面/Python运行时并保持项目依赖，非法覆盖明确失败', async t => {
  const f = await fixture(t), electron = path.join(f.bin, 'electron.exe'), modules = path.join(f.root, '依赖 目录');
  await fs.writeFile(electron, 'fixture'); await fs.mkdir(modules);
  await fs.writeFile(path.join(f.root, 'runtime.local.json'), JSON.stringify({ pythonPath: f.python, pythonModulePath: modules, electronPath: electron }));
  const runtime = createRuntimeLocator({ appRoot: f.root, env: { PATH: '', PYTHONPATH: 'retained' } });
  assert.equal(runtime.electron(), electron);
  assert.equal(runtime.backend('voice').command, f.python);
  assert.equal(runtime.backend('voice').env.PYTHONPATH, modules + path.delimiter + 'retained');
  assert.throws(() => createRuntimeLocator({ appRoot: f.root, pythonPath: '' }).backend('voice'), /Python|绝对/);
  await fs.writeFile(path.join(f.root, 'runtime.local.json'), JSON.stringify({ pythonModulePath: 'relative', electronPath: path.join(f.root, 'missing.exe') }));
  assert.throws(() => runtime.backend('voice'), /依赖|绝对/); assert.throws(() => runtime.electron(), /Electron/);
});

test('后台运行器完整收发 UTF-8 JSON，进度回调异常不破坏结果', async () => {
  const source = `let s='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>{const b=Buffer.from(JSON.stringify({input:JSON.parse(s),args:process.argv.slice(1)}));process.stderr.write('中文进度');process.stdout.write(b.subarray(0,8));setTimeout(()=>process.stdout.write(b.subarray(8)),15)})`;
  const args = ['', '中文 空格', 'literal "quotes"', 'C:\\space folder\\', '\\\\server\\共享\\'];
  const result = await runBackend({ ...nodeCommand(source), args: ['-e', source, ...args] }, { input: { title: '中文标题与空格' }, onProgress() { throw new Error('closed window'); } });
  assert.deepEqual(JSON.parse(result), { input: { title: '中文标题与空格' }, args });
});

test('后台启动错误和非零退出保留可读原因', async () => {
  await assert.rejects(runBackend({ command: path.join(os.tmpdir(), 'studio-missing-executable.exe'), args: [] }), /ENOENT|找不到|cannot find|spawn/);
  await assert.rejects(runBackend(nodeCommand(`process.stderr.write('受控后台失败');process.exit(7)`)), /受控后台失败/);
});

test('启动前取消不运行；运行中取消等进程关闭后返回', async t => {
  const f = await fixture(t), marker = path.join(f.root, '不应写入.txt');
  const before = new AbortController(); before.abort();
  await assert.rejects(runBackend(nodeCommand(`require('fs').writeFileSync(${JSON.stringify(marker)},'bad')`), { signal: before.signal }), { name: 'AbortError' });
  await assert.rejects(fs.stat(marker), { code: 'ENOENT' });
  const running = new AbortController();
  let pid;
  const command = nodeCommand(`process.stderr.write(String(process.pid));let n=0;setInterval(()=>require('fs').writeFileSync(${JSON.stringify(marker)},String(++n)),50)`);
  await assert.rejects(runBackend(command, { signal: running.signal, onProgress(value) { pid = Number(value); running.abort(); } }), { name: 'AbortError' });
  assert.ok(pid > 0);
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  const afterClose = await fs.readFile(marker, 'utf8').catch(() => null);
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(await fs.readFile(marker, 'utf8').catch(() => null), afterClose);
});

test('后台超时只终止本次执行并等关闭', async () => {
  await assert.rejects(runBackend(nodeCommand('setInterval(()=>{},100)'), { timeoutMs: 100 }), /超时/);
});

test('后台父进程结束时清理其自有后代，避免管道和写入残留', { timeout: 30000 }, async t => {
  const f = await fixture(t), marker = path.join(f.root, 'descendant.txt');
  const started = Date.now();
  let parent, descendant;
  await runBackend({ command: path.resolve(__dirname, '../.venv/Scripts/python.exe'), args: ['-B', path.join(__dirname, 'fixtures/parent_exits.py'), marker] }, {
    onProgress(value) {
      parent ||= Number(value.match(/parent:(\d+)/)?.[1]);
      const match = value.match(/descendant:(\d+)/);
      if (match) descendant = Number(match[1]);
    }
  });
  assert.ok(Date.now() - started < 8000, '应主动清理，不能等待后代15秒后自然退出');
  assert.ok(descendant);
  assert.throws(() => process.kill(parent, 0), { code: 'ESRCH' });
  assert.throws(() => process.kill(descendant, 0), { code: 'ESRCH' });
  const after = await fs.readFile(marker, 'utf8').catch(() => null);
  await new Promise(resolve => setTimeout(resolve, 250));
  assert.equal(await fs.readFile(marker, 'utf8').catch(() => null), after);
});

test('taskkill失败反馈原因并通过自有句柄终止Job后代', { timeout: 30000 }, async () => {
  const source = `const cp=require('node:child_process'),path=require('node:path');const original=cp.execFile;cp.execFile=(command,args,options,callback)=>path.basename(command).toLowerCase()==='taskkill.exe'?setImmediate(()=>callback(new Error('受控访问失败'))):original(command,args,options,callback);const {runBackend}=require(${JSON.stringify(path.resolve(__dirname, '../desktop/core/backend-runner.cjs'))});const c=new AbortController();let pid;const messages=[];runBackend({command:process.execPath,args:['-e',"process.stderr.write('ready:'+process.pid);setTimeout(()=>process.exit(0),15000)"]},{signal:c.signal,onProgress(value){messages.push(value);const m=value.match(/ready:(\\d+)/);if(m){pid=Number(m[1]);c.abort()}}}).then(()=>process.exit(1),error=>{let alive=true;try{process.kill(pid,0)}catch{alive=false}process.stdout.write(JSON.stringify({name:error.name,messages,alive}))});`;
  const output = JSON.parse(await runBackend(nodeCommand(source)));
  assert.equal(output.name, 'AbortError'); assert.equal(output.alive, false);
  assert.match(output.messages.join(''), /受控访问失败/);
});
