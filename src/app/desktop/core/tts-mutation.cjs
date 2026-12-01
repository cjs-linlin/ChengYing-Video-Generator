const fs = require('node:fs/promises');
const path = require('node:path');
const failure = code => Object.assign(new Error(code === 'TTS_CONFIGURATION_BUSY'
  ? '配音配置正由其他工作台修改，请稍后重试；异常退出后请关闭所有实例并检查配音配置锁。'
  : '配音配置锁无法创建或释放，请检查文件访问权限并刷新。'), { code });

// Hold one short, cross-process boundary around the connection existence check
// and the corresponding library write/delete. Inner repositories keep their own
// file locks. Future non-Electron hosts must use this same mutation boundary.
function createTtsMutation(userDataDir) {
  if (typeof userDataDir !== 'string' || !path.isAbsolute(userDataDir)) throw failure('TTS_CONFIGURATION_LOCK_FAILED');
  const dir = path.join(userDataDir, 'tts-connections'), lock = path.join(dir, '.configuration-lock');
  let queue = Promise.resolve();
  async function locked(fn) {
    try { await fs.mkdir(dir, { recursive: true }); } catch { throw failure('TTS_CONFIGURATION_LOCK_FAILED'); }
    const deadline = Date.now() + 10000;
    while (true) {
      try { await fs.mkdir(lock); break; }
      catch (error) {
        if (!['EEXIST', 'EPERM', 'EACCES'].includes(error.code)) throw failure('TTS_CONFIGURATION_LOCK_FAILED');
        if (Date.now() >= deadline) throw failure('TTS_CONFIGURATION_BUSY');
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    try { return await fn(); }
    finally { try { await fs.rmdir(lock); } catch { throw failure('TTS_CONFIGURATION_LOCK_FAILED'); } }
  }
  return fn => { const next = queue.then(() => locked(fn)); queue = next.catch(() => {}); return next; };
}
module.exports = { createTtsMutation };
