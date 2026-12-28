const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { randomUUID, createHash } = require('node:crypto');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const appRoot = path.resolve(__dirname, '..');

function parse(args) {
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (key === '--preflight') options.preflight = true;
    else if (['--output-root', '--tools', '--ffmpeg-license'].includes(key) && args[i + 1] && !args[i + 1].startsWith('--')) options[key.slice(2)] = args[++i];
    else throw new Error(`未知或不完整的参数：${key}`);
  }
  return options;
}
function absolute(value, label) {
  if (!value || !path.isAbsolute(value)) throw new Error(`${label}必须为绝对路径。`);
  return path.resolve(value);
}
function ordinaryDirectory(target) {
  const parent = path.dirname(target);
  if (parent !== target) ordinaryDirectory(parent);
  const stat = fs.lstatSync(target, { throwIfNoEntry: false });
  if (stat && (stat.isSymbolicLink() || !stat.isDirectory())) throw new Error(`目录包含链接或普通文件：${target}`);
}
function writeLauncher(root) {
  fs.writeFileSync(path.join(root, '启动验收.ps1'), '\ufeff' + [
    'param([string]$ProfileRoot)', "$ErrorActionPreference = 'Stop'", 'try {',
    "  $program = Join-Path $PSScriptRoot 'package\\win-unpacked\\短视频工作台.exe'",
    "  if (!$ProfileRoot) { $ProfileRoot = Join-Path $PSScriptRoot '验收数据' }",
    "  if (![System.IO.Path]::IsPathRooted($ProfileRoot)) { throw '数据目录必须为绝对路径。' }",
    '  $start = New-Object System.Diagnostics.ProcessStartInfo',
    '  $start.FileName = $program',
    '  $start.UseShellExecute = $false',
    '  $start.Arguments = \'"--studio-profile-root=\' + $ProfileRoot + \'"\'',
    '  $process = [System.Diagnostics.Process]::Start($start)',
    '  $process.WaitForExit()',
    "  if ($process.ExitCode -ne 0) { throw ('启动失败，退出码：' + $process.ExitCode) }",
    "} catch { $_ | Out-File -LiteralPath (Join-Path $PSScriptRoot '启动错误.log') -Encoding utf8; Write-Host $_; Read-Host '按回车关闭' }",
  ].join('\r\n'));
  fs.writeFileSync(path.join(root, '启动验收.cmd'), '@echo off\r\nchcp 65001 >nul\r\npowershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0启动验收.ps1"\r\n', 'utf8');
}
async function build(options) {
  // Workspace executables can inherit a Windows Low integrity label. Keep the
  // runnable hand-off in a fresh user Temp directory; never weaken workspace
  // ACLs or disable Electron's sandbox to make a package launch.
  const temporaryRoot = process.platform === 'win32' ? path.join(os.homedir(), 'AppData/Local/Temp') : os.tmpdir();
  const root = absolute(options['output-root'] || path.join(temporaryRoot, 'short-video-acceptance-' + randomUUID()), '输出目录');
  if (fs.existsSync(root)) throw new Error('输出目录已经存在，请指定全新目录；不会删除或覆盖旧包。');
  ordinaryDirectory(path.dirname(root));
  const tools = absolute(options.tools, '隔离构建工具目录');
  const license = absolute(options['ffmpeg-license'], 'FFmpeg许可证');
  if (!fs.statSync(license).isFile()) throw new Error('FFmpeg许可证不存在。');
  const runtime = createRuntimeLocator({ appRoot });
  const python = runtime.backend('voice');
  const electron = runtime.electron();
  const ffmpeg = runtime.tool('ffmpeg'), ffprobe = runtime.tool('ffprobe');
  if (!fs.existsSync(path.join(tools, 'PyInstaller/__main__.py'))) throw new Error('指定目录缺少PyInstaller；此脚本不会安装依赖。');
  const result = { root, tools, python: python.command, electron, ffmpeg, ffprobe, license };
  if (options.preflight) { console.log(JSON.stringify(result, null, 2)); return result; }
  fs.mkdirSync(root, { recursive: true });
  const temp = path.join(root, 'temp'); fs.mkdirSync(temp);
  const env = { ...python.env, PYTHONPATH: [tools, python.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
    TEMP: temp, TMP: temp, PYINSTALLER_CONFIG_DIR: path.join(root, 'tool-cache/pyinstaller'),
    ELECTRON_BUILDER_CACHE: path.join(tools, 'electron-builder-cache'), ELECTRON_CACHE: path.join(root, 'tool-cache/electron'),
    CSC_IDENTITY_AUTO_DISCOVERY: 'false', PYTHONDONTWRITEBYTECODE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  async function run(name, command, args) {
    console.log(`${name}…`);
    const output = fs.createWriteStream(path.join(root, `${name}.log`));
    await new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd: appRoot, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.pipe(output, { end: false }); child.stderr.pipe(output, { end: false });
      child.once('error', reject);
      child.once('close', code => { output.end(); code === 0 ? resolve() : reject(new Error(`${name}失败（${code}），见${name}.log`)); });
    });
  }
  await run('frontend-build', process.execPath, [path.join(appRoot, 'node_modules/vite/bin/vite.js'), 'build']);
  await run('backend-build', python.command, ['-m', 'PyInstaller', '--noconfirm', '--onedir', '--name', 'studio-backend',
    '--distpath', path.join(root, 'backend'), '--workpath', path.join(root, 'pyinstaller-work'), '--specpath', root,
    '--collect-all', 'edge_tts', '--copy-metadata', 'pillow', '--copy-metadata', 'aiohttp',
    path.join(appRoot, 'backend_entry.py')]);
  const notices = path.join(root, 'notices'); fs.mkdirSync(notices);
  await run('python-notices', python.command, [path.join(__dirname, 'collect-python-notices.py'), path.join(notices, 'python')]);
  require('./collect-frontend-notices.cjs').collectFrontendNotices(path.join(notices, 'frontend'));
  const media = path.join(root, 'ffmpeg'); fs.mkdirSync(media);
  for (const file of [ffmpeg, ffprobe]) fs.copyFileSync(file, path.join(media, path.basename(file)));
  fs.copyFileSync(license, path.join(media, 'LICENSE'));
  const upstreamReadme = path.join(path.dirname(license), 'README.txt');
  if (fs.existsSync(upstreamReadme)) fs.copyFileSync(upstreamReadme, path.join(media, 'UPSTREAM-README.txt'));
  await run('ffmpeg-version', ffmpeg, ['-version']);
  fs.copyFileSync(path.join(root, 'ffmpeg-version.log'), path.join(media, 'BUILD.txt'));
  fs.writeFileSync(path.join(media, 'SOURCE.txt'), 'FFmpeg 9.0.2 essentials (Gyan official build)\nhttps://www.gyan.dev/ffmpeg/builds/\nhttps://www.gyan.dev/ffmpeg/builds/packages/ffmpeg-9.0.2-essentials_build.7z\nhttps://github.com/FFmpeg/FFmpeg/tree/n9.0.2\n');
  const config = {
    appId: 'local.shortvideostudio.desktop', productName: '短视频工作台',
    directories: { app: appRoot, output: path.join(root, 'package') }, electronDist: path.dirname(electron), asar: false, npmRebuild: false,
    files: ['dist/**', 'desktop/**', 'package.json', '!node_modules/**'],
    extraResources: [{ from: path.join(root, 'backend/studio-backend'), to: 'backend' }, { from: media, to: 'ffmpeg' }, { from: notices, to: 'notices' }],
    win: { icon: path.join(appRoot, 'desktop/assets/icons/video-studio.ico'), target: 'dir', signAndEditExecutable: true },
  };
  const configFile = path.join(root, 'electron-builder.json'); fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
  await run('desktop-build', process.execPath, [path.join(appRoot, 'node_modules/electron-builder/cli.js'), '--win', '--dir', '--config', configFile]);
  const executable = path.join(root, 'package/win-unpacked/短视频工作台.exe');
  if (!fs.existsSync(executable)) throw new Error('未找到打包后的桌面入口。');
  writeLauncher(root);
  const manifest = { created: new Date().toISOString(), version: require('../package.json').version, executable, isolatedProfile: path.join(root, '验收数据'),
    runtime: { electron: path.basename(path.dirname(electron)), python: path.basename(python.command) },
    licenseSha256: createHash('sha256').update(fs.readFileSync(license)).digest('hex'),
    ffmpeg: Object.fromEntries([ffmpeg, ffprobe].map(file => [path.basename(file), createHash('sha256').update(fs.readFileSync(file)).digest('hex')])) };
  fs.writeFileSync(path.join(root, 'build-manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ root, executable }, null, 2));
  return manifest;
}
if (require.main === module) build(parse(process.argv.slice(2))).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { build, parse, writeLauncher };
