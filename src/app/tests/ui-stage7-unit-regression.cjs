'use strict';
// Reusable stage-7 offline regression entry point. No dependency install or UI.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const appRoot = path.resolve(__dirname, '..');
const goldenFile = path.join(__dirname, '.cache/stage2/ui/99e11935-6016-4501-bb40-63a7c19b25a5/stage3-legacy-golden.json');
const sha = async file => createHash('sha256').update(await fs.readFile(file)).digest('hex');

async function main() {
  const selected = process.argv[2] || 'all';
  assert.ok(['all', 'node', 'python'].includes(selected));
  const root = path.join(__dirname, '.cache', 'stage7', randomUUID());
  const temp = path.join(root, 'temp');
  await fs.mkdir(temp, { recursive: true });
  const env = { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' };
  const runtime = createRuntimeLocator({ appRoot, env });
  const report = { root, started: new Date().toISOString(), selected, runs: [], limitations: ['Provider tests are offline mocks or loopback contracts, not live Edge/SiliconFlow verification. Existing tests retain their own UUID fixture directories; outer logs and TEMP/TMP are stage7-private.'] };
  async function run(name, command, args, childEnv = env) {
    const stdoutFile = path.join(root, name + '.stdout.log');
    const stderrFile = path.join(root, name + '.stderr.log');
    const stdout = await fs.open(stdoutFile, 'w'), stderr = await fs.open(stderrFile, 'w');
    const started = Date.now();
    const result = await new Promise((resolve, reject) => {
      const child = spawn(command, args, { cwd: appRoot, env: childEnv, windowsHide: true, stdio: ['ignore', stdout.fd, stderr.fd] });
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve({ name, code, signal, elapsedMs: Date.now() - started, stdoutFile, stderrFile }));
    }).finally(() => Promise.all([stdout.close(), stderr.close()]));
    report.runs.push(result);
    console.log(JSON.stringify(result));
    return result;
  }
  try {
    if (selected !== 'python') {
      const files = (await fs.readdir(__dirname)).filter(n => /\.test\.(cjs|mjs)$/.test(n)).sort().map(n => path.join('tests', n));
      report.nodeFiles = files;
      const exists = await fs.stat(goldenFile).then(() => true, () => false);
      let golden;
      if (exists) {
        golden = JSON.parse(await fs.readFile(goldenFile, 'utf8'));
        report.golden = { file: goldenFile, originalFolder: golden.result.folder, before: await Promise.all(golden.files.map(async f => ({ relative: f.relative, sha256: await sha(path.join(golden.result.folder, f.relative)) }))) };
        env.STUDIO_STAGE3_GOLDEN = goldenFile;
      }
      const result = await run('node', process.execPath, ['--test', '--test-concurrency=1', ...files]);
      if (golden) {
        report.golden.after = await Promise.all(golden.files.map(async f => ({ relative: f.relative, sha256: await sha(path.join(golden.result.folder, f.relative)) })));
        assert.deepEqual(report.golden.after, report.golden.before, 'original golden fixture remains byte-identical');
      }
      assert.equal(result.code, 0, 'Node regression must pass');
    }
    if (selected !== 'node') {
      const spec = runtime.backend('media');
      // Block any external socket in the unittest process. All Provider calls
      // must stay controlled; loopback servers are allowed by contract tests.
      const code = [
        'import socket,sys,unittest',
        'original_connect=socket.socket.connect',
        'def guarded_connect(self,address):',
        "    if isinstance(address,tuple) and address[0] not in ('127.0.0.1','localhost','::1'): raise AssertionError('stage7 offline tests cannot connect externally')",
        '    return original_connect(self,address)',
        'socket.socket.connect=guarded_connect',
        "suite=unittest.defaultTestLoader.discover('tests',pattern='test_*.py')",
        'result=unittest.TextTestRunner(verbosity=2).run(suite)',
        'sys.exit(0 if result.wasSuccessful() else 1)',
      ].join('\n');
      const result = await run('python', spec.command, ['-c', code], spec.env);
      assert.equal(result.code, 0, 'Python regression must pass');
    }
    report.passed = true;
  } catch (error) {
    report.error = error.stack;
    throw error;
  } finally {
    report.finished = new Date().toISOString();
    await fs.writeFile(path.join(root, 'unit-regression-report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ root, passed: !!report.passed, error: report.error }));
  }
}
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; });
module.exports = { main };
