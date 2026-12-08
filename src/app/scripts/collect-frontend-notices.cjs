const fs = require('node:fs');
const path = require('node:path');
function collectFrontendNotices(destination) {
  fs.mkdirSync(destination, { recursive: false });
  const visited = new Set();
  function collect(name) {
    if (visited.has(name)) return;
    visited.add(name);
    const root = path.resolve(__dirname, '../node_modules', name);
    const metadata = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const target = path.join(destination, name.replaceAll('/', '__'));
    fs.mkdirSync(target);
    const notices = fs.readdirSync(root).filter(file => /^(license|copying|notice)/i.test(file) && fs.statSync(path.join(root, file)).isFile());
    for (const file of notices) fs.copyFileSync(path.join(root, file), path.join(target, file));
    fs.writeFileSync(path.join(target, 'package-notice.json'), JSON.stringify({ name, version: metadata.version, license: metadata.license, repository: metadata.repository }, null, 2));
    for (const dependency of Object.keys(metadata.dependencies || {})) collect(dependency);
  }
  for (const name of Object.keys(require('../package.json').dependencies)) collect(name);
  return [...visited];
}
module.exports = { collectFrontendNotices };
