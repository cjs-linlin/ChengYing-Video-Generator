'use strict';
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const VIDEO = /\.(mp4|mov|mkv|avi|webm|m4v)$/i;
function videoPath(text) {
  if (typeof text !== 'string') return null;
  let value = text.trim().replace(/^"(.*)"$/, '$1');
  if (value.startsWith('file://')) { try { value = fileURLToPath(value); } catch { return null; } }
  return !/[\x00-\x1f]/.test(value) && path.isAbsolute(value) && VIDEO.test(value) ? path.normalize(value) : null;
}
function dropFiles(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) return [];
  const offset = buffer.readUInt32LE(0), wide = buffer.readUInt32LE(16) !== 0;
  if (offset < 20 || offset >= buffer.length || wide && (buffer.length - offset) % 2) return [];
  return buffer.subarray(offset).toString(wide ? 'utf16le' : 'utf8').split('\0').filter(Boolean);
}
// Invoked only by the user's explicit click/paste action; never poll the clipboard.
function readVideoClipboard(clipboard) {
  if (!clipboard) return null;
  const formats = clipboard.availableFormats();
  for (const format of ['FileNameW', 'CF_HDROP', 'FileDrop']) {
    if (!formats.includes(format)) continue;
    const buffer = clipboard.readBuffer(format);
    const values = format === 'FileNameW' ? buffer.toString('utf16le').split('\0') : dropFiles(buffer);
    for (const value of values) { const file = videoPath(value); if (file) return file; }
  }
  for (const value of (clipboard.readText?.() || '').split(/\r?\n/)) { const file = videoPath(value); if (file) return file; }
  return null;
}
module.exports = { videoPath, dropFiles, readVideoClipboard };
