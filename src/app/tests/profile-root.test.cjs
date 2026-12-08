const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { configureProfile } = require('../desktop/core/profile-root.cjs');

test('ordinary launch never reads or redirects profile paths', () => {
  assert.equal(configureProfile({}, ['app']), null);
  assert.throws(() => configureProfile({}, ['--studio-headless']), /独立数据目录/);
});
test('explicit isolated launch keeps every Electron destination below its root', () => {
  const root = path.resolve(__dirname, '.cache/stage7', randomUUID());
  const paths = {};
  try {
    const result = configureProfile({ setPath: (key, value) => { paths[key] = value; }, setAppLogsPath: value => { paths.logs = value; } }, [`--studio-profile-root=${root}`, '--studio-headless']);
    assert.equal(result.headless, true);
    assert.equal(Object.keys(paths).length, 13);
    for (const value of Object.values(paths)) {
      assert.ok(path.relative(root, value) && !path.relative(root, value).startsWith('..'));
      assert.ok(fs.statSync(value).isDirectory());
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
test('reject ambiguous, relative, disk root and linked profile paths before redirecting storage', () => {
  assert.throws(() => configureProfile({}, ['--studio-profile-root=relative']), /绝对路径/);
  assert.throws(() => configureProfile({}, [`--studio-profile-root=${path.parse(__dirname).root}`]), /根目录/);
  assert.throws(() => configureProfile({}, ['--studio-profile-root=x', '--studio-profile-root=y']), /一次/);
  const root = path.resolve(__dirname, '.cache/stage7', randomUUID());
  fs.mkdirSync(root, { recursive: true });
  try {
    const target = path.join(root, 'target'); fs.mkdirSync(target);
    const link = path.join(root, 'link'); fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => configureProfile({}, [`--studio-profile-root=${link}`]), /链接/);
    fs.writeFileSync(path.join(root, 'file'), 'x');
    assert.throws(() => configureProfile({}, [`--studio-profile-root=${path.join(root, 'file')}`]), /普通文件/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
