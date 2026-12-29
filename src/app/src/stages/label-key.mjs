export const LABEL_STYLE_VERSION = 'stage-label-v1';

const encoder = new TextEncoder();
const dimension = value => value === null || value === undefined ? 'null' : String(Math.floor(Number(value) * 1000 + .5));

function canonicalPrefix({ width, height, sourceWidth = null, sourceHeight = null }) {
  return `${LABEL_STYLE_VERSION}\n${width}\n${height}\n${dimension(sourceWidth)}\n${dimension(sourceHeight)}\n`;
}

async function digest(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('当前环境不支持阶段标签哈希。');
  const result = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(result)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function labelContentKey({ text, width, height, sourceWidth = null, sourceHeight = null }) {
  const normalized = typeof text === 'string' ? text.trim() : '';
  const encoded = encoder.encode(normalized);
  const prefix = encoder.encode(`${canonicalPrefix({ width, height, sourceWidth, sourceHeight })}${encoded.length}\n`);
  const bytes = new Uint8Array(prefix.length + encoded.length);
  bytes.set(prefix, 0); bytes.set(encoded, prefix.length);
  return digest(bytes);
}
