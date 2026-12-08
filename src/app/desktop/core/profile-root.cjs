const fs = require('node:fs');
const path = require('node:path');

// Only an explicit launch argument changes storage. A normal launch retains
// Electron's existing profile and the application's existing archive settings.
function configureProfile(app, argv = process.argv) {
  const roots = argv.filter(arg => arg.startsWith('--studio-profile-root='));
  const headless = argv.includes('--studio-headless');
  if (roots.length > 1) throw new Error('独立数据目录只能指定一次。');
  if (!roots.length) {
    if (headless) throw new Error('隐藏验收必须指定独立数据目录。');
    return null;
  }
  const value = roots[0].slice('--studio-profile-root='.length);
  if (!path.isAbsolute(value)) throw new Error('独立数据目录必须为绝对路径。');
  const root = path.resolve(value);
  if (root === path.parse(root).root) throw new Error('独立数据目录不能为磁盘根目录。');
  function directory(target) {
    const parent = path.dirname(target);
    if (parent !== target) directory(parent);
    const stat = fs.lstatSync(target, { throwIfNoEntry: false });
    if (stat) {
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('独立数据目录不能包含链接或普通文件。');
    } else fs.mkdirSync(target);
  }
  directory(root);
  const paths = {
    appData: 'app-data', userData: 'app-data/short-video-desktop',
    sessionData: 'session', temp: 'temp', documents: 'documents', home: 'home',
    downloads: 'downloads', music: 'music', pictures: 'pictures', videos: 'videos',
    desktop: 'desktop', crashDumps: 'crash-dumps',
  };
  // Validate every destination before redirecting any Electron storage path.
  for (const relative of [...Object.values(paths), 'logs']) directory(path.join(root, relative));
  for (const [key, relative] of Object.entries(paths)) app.setPath(key, path.join(root, relative));
  app.setAppLogsPath(path.join(root, 'logs'));
  return { root, headless };
}

module.exports = { configureProfile };
