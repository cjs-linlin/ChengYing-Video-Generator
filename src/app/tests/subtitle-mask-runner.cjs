'use strict';
// Use the project's runtime contract (including module and media-tool paths).
const path = require('node:path');
const { createRuntimeLocator } = require('../desktop/core/runtime-locator.cjs');
const { runBackend } = require('../desktop/core/backend-runner.cjs');
async function main() {
  const runtime = createRuntimeLocator({ appRoot: path.resolve(__dirname, '..') });
  const spec = runtime.backend('media');
  const args = process.argv.slice(2);
  const result = await runBackend({ ...spec, args: args.length ? args : ['-m', 'unittest', 'discover', '-s', 'tests', '-p', 'test_stage5_mask.py', '-v'] },
    { timeoutMs: 240000, onProgress: text => process.stderr.write(text) });
  process.stdout.write(result);
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
