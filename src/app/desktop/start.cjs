// Keep Electron's CLI/signal handling while allowing a machine-local runtime.
const path = require('node:path');
const { createRuntimeLocator } = require('./core/runtime-locator.cjs');
try {
  const runtime = createRuntimeLocator({ appRoot: path.join(__dirname, '..') });
  process.env.ELECTRON_OVERRIDE_DIST_PATH = path.dirname(runtime.electron());
  delete process.env.ELECTRON_RUN_AS_NODE;
  require('electron/cli.js');
} catch (error) {
  console.error(`工作台启动失败：${error.message}`);
  process.exitCode = 1;
}
