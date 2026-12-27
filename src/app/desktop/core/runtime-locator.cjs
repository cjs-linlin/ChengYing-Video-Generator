const fs = require('node:fs');
const path = require('node:path');

const scripts = { media: 'media_prototype.py', voice: 'voice_service.py', platform: 'platform_assets.py', font: 'font_service.py', narration: 'narration_prepare.py', 'stage-media': 'multistage_media.py', 'neutral-audio':'neutral_audio.py' };

function createRuntimeLocator(options = {}) {
  const appRoot = path.resolve(options.appRoot || path.join(__dirname, '../..'));
  const env = { ...(options.env || process.env) };
  const searchPath = env.PATH || env.Path || '';
  const suffix = process.platform === 'win32' ? '.exe' : '';

  function file(absolute, label) {
    if (typeof absolute !== 'string' || !path.isAbsolute(absolute)) throw new Error(`${label} 路径必须为绝对路径。`);
    if (!fs.statSync(absolute, { throwIfNoEntry: false })?.isFile()) throw new Error(`未找到 ${label}：${absolute}`);
    return path.resolve(absolute);
  }
  function localConfig() {
    const configFile = path.join(appRoot, 'runtime.local.json');
    if (!fs.existsSync(configFile)) return {};
    let config;
    try { config = JSON.parse(fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '')); }
    catch { throw new Error('runtime.local.json 无法解析，请检查本地运行配置。'); }
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('本地运行配置须为 JSON 对象。');
    return config;
  }
  function electron() {
    const overridden = env.ELECTRON_OVERRIDE_DIST_PATH ? path.join(env.ELECTRON_OVERRIDE_DIST_PATH, 'electron' + suffix) : undefined;
    return file(options.electronPath ?? env.STUDIO_ELECTRON_PATH ?? overridden ?? localConfig().electronPath ?? path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron' + suffix), 'Electron');
  }
  function tool(name) {
    if (!['ffmpeg', 'ffprobe'].includes(name)) throw new Error('未知媒体工具。');
    const explicit = options[`${name}Path`] ?? env[`STUDIO_${name.toUpperCase()}_PATH`] ?? localConfig()[`${name}Path`];
    if (explicit !== undefined && explicit !== null) {
      if (typeof explicit !== 'string' || !explicit) throw new Error(`${name} 路径无效。`);
      return file(explicit, name);
    }
    if (options.isPackaged && options.resourcesPath) return file(path.join(options.resourcesPath, 'ffmpeg', name + suffix), name);
    for (let folder of searchPath.split(path.delimiter)) {
      folder = folder.trim().replace(/^"(.*)"$/, '$1');
      if (!folder || !path.isAbsolute(folder)) continue;
      const candidate = path.join(folder, name + suffix);
      if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) return path.resolve(candidate);
    }
    throw new Error(`未找到 ${name}，请配置 STUDIO_${name.toUpperCase()}_PATH 或 runtime.local.json。`);
  }
  function backend(kind, args = []) {
    if (!Object.hasOwn(scripts, kind)) throw new Error('未知后台操作类型。');
    const childEnv = { ...env, PYTHONUTF8: '1' };
    for (const key of Object.keys(childEnv)) if (key.toLowerCase() === 'path') delete childEnv[key];
    childEnv.PATH = searchPath;
    if (['media', 'platform', 'narration', 'stage-media','neutral-audio'].includes(kind) || kind === 'voice' && ['preview','music-preview'].includes(args[0])) {
      childEnv.STUDIO_FFMPEG_PATH = tool('ffmpeg');
      if (!['platform','voice'].includes(kind)) childEnv.STUDIO_FFPROBE_PATH = tool('ffprobe');
      const dirs = [childEnv.STUDIO_FFMPEG_PATH, !['platform','voice'].includes(kind) && childEnv.STUDIO_FFPROBE_PATH].filter(Boolean).map(file => path.dirname(file));
      childEnv.PATH = [...new Set(dirs)].join(path.delimiter) + path.delimiter + searchPath;
    }
    if (options.isPackaged) {
      if (!options.resourcesPath || !path.isAbsolute(options.resourcesPath)) throw new Error('缺少有效的打包资源目录。');
      return { command: file(path.join(options.resourcesPath, 'backend', 'studio-backend.exe'), '本地处理组件'), args: [kind, ...args], env: childEnv, cwd: appRoot };
    }
    const config = localConfig();
    const python = options.pythonPath ?? env.STUDIO_PYTHON_PATH ?? config.pythonPath ?? path.join(appRoot, '.venv', 'Scripts', 'python.exe');
    const modules = options.pythonModulePath ?? env.STUDIO_PYTHON_MODULE_PATH ?? config.pythonModulePath;
    if (modules !== undefined && modules !== null) {
      if (typeof modules !== 'string' || !path.isAbsolute(modules) || !fs.statSync(modules, { throwIfNoEntry: false })?.isDirectory()) throw new Error('Python 依赖目录必须为存在的绝对路径。');
      childEnv.PYTHONPATH = [modules, env.PYTHONPATH].filter(Boolean).join(path.delimiter);
    }
    return { command: file(python, 'Python 后台'), args: [file(path.join(appRoot, scripts[kind]), '后台脚本'), ...args], env: childEnv, cwd: appRoot };
  }
  return { tool, backend, electron };
}

module.exports = { createRuntimeLocator };
