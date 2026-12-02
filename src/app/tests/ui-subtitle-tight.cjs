'use strict';
// Hidden isolated rendering only; this never attaches to a user's app/window.
const fs = require('node:fs/promises'), path = require('node:path'), assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const appRoot = path.resolve(__dirname, '..');
async function main() {
  if (process.versions.electron) return render(process.argv.at(-1));
  const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
  const { runBackend } = require('../desktop/core/backend-runner.cjs');
  const runtime = createRuntimeLocator({ appRoot }), root = path.join(__dirname, '.cache', 'subtitle-tight-ui', randomUUID());
  await fs.mkdir(root, { recursive: true });
  const { subtitleBoxPreviewStyle, subtitleMaskPreviewStyle } = await import('../src/subtitle-mask.mjs');
  const cases = [
    { width: 216, height: 384, text: '短句', size: 14, opacity: 50 },
    { width: 216, height: 384, text: '这是一条长字幕需要自动换行完整显示', size: 14, opacity: 50 },
    { width: 216, height: 384, text: '第一行\n第二行', size: 14, opacity: 100 },
    { width: 216, height: 384, text: '透明底框', size: 14, opacity: 0 },
    { width: 384, height: 384, text: '正方形中同样贴字', size: 14, opacity: 50 },
    { width: 384, height: 384, text: '大号字幕自动换行测试', size: 32, opacity: 50 },
    { width: 360, height: 640, text: '黑体非整数字号\n底框仍然一致', size: 20, opacity: 50, font: 'SimHei' },
    { width: 360, height: 640, text: '宋体测试', size: 14, opacity: 50, font: 'SimSun' },
  ].map(item => ({ position: 'bottom', font: 'Microsoft YaHei', ...item }));
  const spec = runtime.backend('media');
  const py = `import json,sys;sys.path.insert(0,'.');from media_prototype import subtitle_box_layout;cases=json.loads(sys.argv[1]);print(json.dumps([{k:v for k,v in subtitle_box_layout(c['width'],c['height'],c['size'],c['position'],c['text'],c['font']).items() if k!='font'} for c in cases],ensure_ascii=False))`;
  const expected = JSON.parse(await runBackend({ ...spec, args: ['-c', py, JSON.stringify(cases)] }));
  const fixture = cases.map((item, i) => ({ ...item, expected: expected[i], box: subtitleBoxPreviewStyle(item), mask: subtitleMaskPreviewStyle(item) }));
  await fs.writeFile(path.join(root, 'fixture.json'), JSON.stringify(fixture));
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  // Real Chromium renderers use the same direct, hidden launch as the project's
  // UI harness; the backend Windows job wrapper is for command-line media.
  const { spawn, execFile } = require('node:child_process');
  const child = spawn(runtime.electron(), [__filename, `--user-data-dir=${path.join(root, 'chromium')}`, root], { env, cwd: appRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (process.platform === 'win32') execFile(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
      else child.kill();
      reject(new Error('hidden subtitle renderer timed out'));
    }, 45000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error(`hidden subtitle renderer exited ${code}`)); });
  });
}
async function render(root) {
  const { app, BrowserWindow, session } = require('electron');
  require('node:fs').writeFileSync(path.join(root, 'startup.json'), JSON.stringify({ argv: process.argv, electron: process.versions.electron, ready: app.isReady() }));
  app.commandLine.appendSwitch('disable-gpu');
  app.setPath('userData', path.join(root, 'profile'));
  await app.whenReady();
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^file:/.test(details.url) }));
  const fixtures = JSON.parse(await fs.readFile(path.join(root, 'fixture.json'), 'utf8'));
  const html = '<!doctype html><meta charset="utf-8"><style>body{margin:0;padding:16px;background:#edf0f2;display:flex;gap:16px;flex-wrap:wrap;font-family:sans-serif}.sample{position:relative;container-type:size;background:#c0c0c0;flex:none}label{position:absolute;top:12px;left:12px;font-size:12px}</style>' + fixtures.map((f, i) => `<div class="sample" data-index="${i}" style="width:${f.width}px;height:${f.height}px"><label>${i + 1} · ${f.opacity}%</label><div class="caption"><span class="mask"></span></div></div>`).join('');
  const file = path.join(root, 'index.html'); await fs.writeFile(file, html);
  const win = new BrowserWindow({ show: false, width: 1600, height: 1240, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await win.loadFile(file);
    const actual = await win.webContents.executeJavaScript(`(async()=>{const fixtures=${JSON.stringify(fixtures)};for(const sample of document.querySelectorAll('.sample')){const f=fixtures[Number(sample.dataset.index)],caption=sample.querySelector('.caption'),mask=sample.querySelector('.mask');Object.assign(caption.style,f.box);Object.assign(mask.style,f.mask);caption.append(document.createTextNode(f.text));}await document.fonts.ready;return [...document.querySelectorAll('.sample')].map(sample=>{const r=sample.getBoundingClientRect(),caption=sample.querySelector('.caption'),mask=sample.querySelector('.mask'),b=caption.getBoundingClientRect(),m=mask.getBoundingClientRect(),s=getComputedStyle(caption);return {left:b.left-r.left,top:b.top-r.top,width:b.width,height:b.height,maskWidth:m.width,maskHeight:m.height,paddingX:parseFloat(s.paddingLeft),paddingY:parseFloat(s.paddingTop),radius:parseFloat(s.borderRadius),maskOpacity:getComputedStyle(mask).opacity,textOpacity:s.opacity};});})()`);
    await fs.writeFile(path.join(root, 'preview.png'), (await win.webContents.capturePage()).toPNG());
    await fs.writeFile(path.join(root, 'verification.json'), JSON.stringify({ root, actual, expected: fixtures.map(f => f.expected) }, null, 2));
    actual.forEach((item, i) => {
      for (const key of ['left', 'top', 'width', 'height', 'paddingX', 'paddingY', 'radius']) assert.ok(Math.abs(item[key] - fixtures[i].expected[key]) < 1.1, `${i} ${key}: browser ${item[key]} Python ${fixtures[i].expected[key]}`);
      assert.equal(item.maskWidth, item.width); assert.equal(item.maskHeight, item.height);
      assert.equal(Number(item.maskOpacity), fixtures[i].opacity / 100); assert.equal(item.textOpacity, '1');
    });
    await fs.writeFile(path.join(root, 'preview.png'), (await win.webContents.capturePage()).toPNG());
    await fs.writeFile(path.join(root, 'verification.json'), JSON.stringify({ passed: true, hidden: true, root, actual, expected: fixtures.map(f => f.expected) }, null, 2));
    process.stdout.write(JSON.stringify({ passed: true, cases: actual.length, root }) + '\n');
  } finally { win.destroy(); app.quit(); }
}
if (process.versions.electron || require.main === module) main().catch(error => { console.error(error); if (process.versions.electron) require('electron').app.exit(1); else process.exitCode = 1; });
