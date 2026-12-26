'use strict';
const fs = require('node:fs/promises');
const { flushTimings } = require('../../desktop/core/performance-timing.cjs');

// A fixture owns its entire userData directory. Drain diagnostic writes before
// deleting it; production operations deliberately do not await disk logging.
async function removeTimedFixture(folder, options) {
  await flushTimings();
  return fs.rm(folder, options);
}
module.exports = { removeTimedFixture };
