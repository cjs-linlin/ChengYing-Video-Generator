import manifest from '../desktop/assets/fonts/manifest.json';
export const DEFAULT_COVER_FONT = manifest.defaultId;
export const builtinCoverFonts = manifest.fonts;
const pending = new Map();
export function ensureBuiltinCoverFont(id) {
  if (!builtinCoverFonts.some(font => font.id === id)) return Promise.resolve();
  if (!pending.has(id)) pending.set(id, (async () => {
    const result = await window.studio.builtinCoverFont(id);
    if (result?.error || !result?.bytes) throw new Error(result?.error || '内置字体不可用。');
    const face = await new FontFace(id, new Uint8Array(result.bytes)).load();
    document.fonts.add(face);
  })().catch(error => { pending.delete(id); throw error; }));
  return pending.get(id);
}
