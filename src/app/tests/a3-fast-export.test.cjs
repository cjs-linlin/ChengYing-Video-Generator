'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { wavSamples, wavFacts } = require('../desktop/core/narration-service.cjs');

function wavBuffer(samples) {
  const payload = Buffer.alloc(samples.length * 2);
  samples.forEach((value, index) => payload.writeInt16LE(value, index * 2));
  const fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); fmt.writeUInt16LE(1, 2); fmt.writeUInt32LE(48000, 4);
  fmt.writeUInt32LE(96000, 8); fmt.writeUInt16LE(2, 12); fmt.writeUInt16LE(16, 14);
  const extra = Buffer.from('junkdata', 'ascii');
  const chunks = Buffer.concat([
    Buffer.from('fmt ', 'ascii'), Buffer.from([16, 0, 0, 0]), fmt,
    Buffer.from('JUNK', 'ascii'), Buffer.from([extra.length, 0, 0, 0]), extra,
    Buffer.from('data', 'ascii'), Buffer.from([payload.length & 255, (payload.length >> 8) & 255, (payload.length >> 16) & 255, (payload.length >> 24) & 255]), payload,
  ]);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii'); header.writeUInt32LE(4 + chunks.length, 4); header.write('WAVE', 8, 'ascii');
  return Buffer.concat([header, chunks]);
}

test('wavFacts counts and hashes a WAV in one read with the same facts as header scan and SHA-256', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'cy-a3-wav-'));
  try {
    const file = path.join(root, 'mix.wav');
    const samples = Array.from({ length: 700000 }, (_, index) => ((index * 37) % 65536) - 32768);
    const bytes = wavBuffer(samples);
    await fs.writeFile(file, bytes);
    const facts = await wavFacts(file);
    assert.equal(facts.samples, samples.length);
    assert.equal(facts.samples, await wavSamples(file));
    assert.equal(facts.sha256, createHash('sha256').update(bytes).digest('hex'));
    await fs.writeFile(file, bytes.subarray(0, bytes.length - 1));
    await assert.rejects(wavFacts(file), { code: 'INVALID_NARRATION_CACHE' });
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
