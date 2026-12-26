'use strict';

// Observability only: never put request text, paths, credentials, or commands in
// this log, and never let a logging failure change a production result.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage(), writers = new Map();
const PREFIX = '@CY_TIMING ';
const LIMIT = 10 * 1024 * 1024;
const FIELDS = new Set(['taskId','jobId','stageId','key','cacheHit','basis','kind','mode','provider','stageCount','sourceCount','platformCount','fileCount','bytes','copiedBytes','totalBytes','sampleCount','frameCount','fps','width','height','queueMs','logicalRequestCount','encoder','preset','pixelFormat','encodeKind','countFrames','errorCode','phase']);
function clean(details = {}) {
  const result = {};
  for (const [key, value] of Object.entries(details)) {
    if (!FIELDS.has(key)) continue;
    if (typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) result[key] = value;
    else if (typeof value === 'string' && /^[A-Za-z0-9_.:+-]{1,120}$/.test(value)) result[key] = value;
  }
  return result;
}
function writer(userDataDir) {
  const root = path.resolve(userDataDir), filename = timingLogFile(root);
  if (writers.has(root)) return writers.get(root);
  let tail = Promise.resolve(), bytes = null, pending = 0;
  const item = { filename, flush: () => tail, append(record) {
    if (pending >= 4096) return;
    pending++;
    tail = tail.then(async () => {
      const line = JSON.stringify(record) + '\n';
      if (bytes === null) {
        await fs.mkdir(path.dirname(filename), { recursive: true });
        bytes = await fs.stat(filename).then(stat => stat.size).catch(() => 0);
      }
      if (bytes + Buffer.byteLength(line) > LIMIT) {
        const previous=filename.replace(/\.jsonl$/,'.previous.jsonl');
        await fs.rm(previous, { force: true });
        await fs.rename(filename, previous).catch(error => { if (error.code !== 'ENOENT') throw error; });
        bytes = 0;
      }
      await fs.appendFile(filename, line, 'utf8'); bytes += Buffer.byteLength(line);
    }).catch(() => { bytes = null; }).finally(() => { pending--; });
  } };
  writers.set(root, item); return item;
}
function emit(state, record) {
  try {
    state.writer.append({ version: 1, timestamp: new Date().toISOString(), pid: process.pid,
      traceId: state.traceId, spanId: state.spanId, parentSpanId: state.parentSpanId, source: 'node', ...record });
    if (process.env.CY_PERFORMANCE_STDOUT === '1' && record.event === 'end') console.info('[performance]', record.operation, record.durationMs, record.status);
  } catch { /* Diagnostics must be fail-open. */ }
}
async function span(state, operation, details, work) {
  const started = performance.now(); let status = 'ok', errorCode;
  emit(state, { event: 'start', operation, details: clean(details) });
  return context.run(state, async () => {
    try { return await work(); }
    catch (error) { status = error?.name === 'AbortError' || error?.code === 'ABORT_ERR' ? 'cancelled' : 'error'; errorCode = error?.code; throw error; }
    finally { emit(state, { event: 'end', operation, status, durationMs: +(performance.now() - started).toFixed(3), details: clean({ ...details, errorCode }) }); }
  });
}
function withTiming(userDataDir, operation, details, work) {
  if (process.env.CY_PERFORMANCE_LOG === '0') return work();
  const parent = context.getStore();
  if (!parent && !userDataDir) return work();
  const log = userDataDir ? writer(userDataDir) : parent.writer;
  const inherited = parent?.writer === log ? parent : null;
  return span({ writer: log, traceId: inherited?.traceId || randomUUID(), spanId: randomUUID(), parentSpanId: inherited?.spanId || null }, operation, details, work);
}
function timed(operation, details, work) { return withTiming(undefined, operation, details, work); }
function backendTimingEnv() {
  const state = context.getStore();
  return state ? { CY_TIMING_ENABLED: '1', CY_TIMING_TRACE_ID: state.traceId, CY_TIMING_PARENT_SPAN_ID: state.spanId } : {};
}
function backendRecord(record) {
  const state = context.getStore();
  if (!state || record?.event !== 'end' || !/^[a-z][a-z0-9_.-]{0,79}$/.test(record.operation || '') || !Number.isFinite(record.durationMs) || record.durationMs < 0) return;
  const uuid = value => /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value || '');
  emit(state, { event: 'end', source: 'python', spanId: uuid(record.spanId)?record.spanId:randomUUID(), parentSpanId: uuid(record.parentSpanId)?record.parentSpanId:state.spanId, operation: record.operation,
    status: ['ok','error','cancelled'].includes(record.status) ? record.status : 'error',
    durationMs: record.durationMs, details: clean(record.details) });
}
function timingLogFile(userDataDir) { return path.join(path.resolve(userDataDir),'logs',`performance-${process.pid}.jsonl`); }
async function flushTimings(timeoutMs=0) {
  const pending=Promise.all([...writers.values()].map(item => item.flush()));
  if(!timeoutMs)return pending;
  let timer;
  try { await Promise.race([pending,new Promise(done=>{timer=setTimeout(done,timeoutMs);timer.unref?.();})]); }
  finally { clearTimeout(timer); }
}
module.exports = { withTiming, timed, backendTimingEnv, backendRecord, flushTimings, timingLogFile, PREFIX };
