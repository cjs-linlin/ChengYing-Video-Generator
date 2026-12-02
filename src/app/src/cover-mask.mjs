export const DEFAULT_COVER_MASK_MODE = 'bottom-gradient';
export const DEFAULT_COVER_MASK_COLOR = '#000000';
export const coverMaskOptions = Object.freeze([
  { label: '无蒙版', value: 'none' },
  { label: '底部深色渐变（推荐）', value: 'bottom-gradient' },
  { label: '居中 / 四周暗角', value: 'vignette' },
  { label: '全屏纯色', value: 'color' },
  { label: '背景图片', value: 'image' },
]);
export const isImageCoverMask = mode => mode === 'image' || mode === 'custom';

// Accept library settings and persisted platform rows without rewriting either.
export function coverMaskStyle(settings = {}) {
  const mode = settings.maskMode ?? settings.mask_mode ?? DEFAULT_COVER_MASK_MODE;
  const color = settings.maskColor ?? settings.mask_color ?? DEFAULT_COVER_MASK_COLOR;
  const opacity = Number(settings.maskOpacity ?? settings.mask_opacity ?? 50);
  const backgrounds = {
    none: 'transparent',
    'bottom-gradient': 'linear-gradient(to bottom, transparent 22%, #000000 100%)',
    vignette: 'radial-gradient(ellipse 70.710678% 70.710678% at center, transparent 28%, #000000 100%)',
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : DEFAULT_COVER_MASK_COLOR,
    white: '#ffffff',
  };
  return { background: backgrounds[mode] ?? 'transparent', opacity: mode === 'none' ? 0 : Math.min(100, Math.max(0, Number.isFinite(opacity) ? opacity : 50)) / 100 };
}
