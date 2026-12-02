// Keep these 384-high design coordinates aligned with media_prototype.py.
export const SUBTITLE_MASK_MARGINS = Object.freeze({ low: 12, bottom: 25, raised: 45, higher: 65 });
export const SUBTITLE_BOX = Object.freeze({ paddingX: 12, paddingY: 6, radius: 6, lineHeight: 1.45 });
const heightUnit = value => `${value / 384 * 100}cqh`;

export function bottomSubtitleMaskPreset() {
  return {
    subtitleMask: true,
    subtitlePosition: 'bottom',
    subtitleMaskStyle: { mode: 'color', color: '#000000', opacity: 50 },
  };
}

/** The actual video canvas must be container-type:size. Put the text and its
 * inset mask inside this content-sized wrapper. Padding also stays fixed when
 * the mask is off, so switching presets does not move the subtitle. */
export function subtitleBoxPreviewStyle({ size = 14, position = 'bottom', font = 'Microsoft YaHei', color = 'white' } = {}) {
  const fontSize = Number.isFinite(Number(size)) && Number(size) > 0 ? Number(size) : 14;
  return {
    position: 'absolute', left: '50%', right: 'auto', bottom: `${(SUBTITLE_MASK_MARGINS[position] ?? 25) / 384 * 100}%`,
    transform: 'translateX(-50%)', width: 'max-content', maxWidth: '92%', height: 'auto', maxHeight: 'none',
    boxSizing: 'border-box', display: 'block', padding: `${heightUnit(SUBTITLE_BOX.paddingY)} ${heightUnit(SUBTITLE_BOX.paddingX)}`,
    margin: '0', borderRadius: heightUnit(SUBTITLE_BOX.radius), isolation: 'isolate', pointerEvents: 'none',
    fontFamily: `"${font}",sans-serif`, fontSize: heightUnit(fontSize), lineHeight: SUBTITLE_BOX.lineHeight,
    fontWeight: '400', color: color === 'yellow' ? '#ffff00' : '#ffffff', textAlign: 'center',
    whiteSpace: 'pre-wrap', wordBreak: 'break-all', overflowWrap: 'anywhere', overflow: 'visible',
    background: 'transparent', textShadow: `0 0 ${heightUnit(.25)} #000`,
  };
}

/** Inset layer inside the text wrapper, never a full-width sibling. Opacity
 * affects only the background. Old null settings use the same black 50% box. */
export function subtitleMaskPreviewStyle({ mode = 'color', color = '#000000', opacity = 50, imageUrl = '', enabled = true, legacy = false } = {}) {
  if (!enabled || !['color', 'gradient', 'image'].includes(mode)) return { display: 'none' };
  const opacityValue = legacy ? 50 : Number.isFinite(Number(opacity)) ? Math.max(0, Math.min(100, Number(opacity))) : 50;
  const maskColor = legacy ? '#000000' : /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000';
  return {
    position: 'absolute', inset: '0', width: 'auto', height: 'auto', borderRadius: 'inherit', zIndex: '-1', pointerEvents: 'none',
    backgroundColor: mode === 'image' && !legacy ? 'transparent' : maskColor,
    backgroundImage: mode === 'image' && !legacy && imageUrl ? `url(${JSON.stringify(String(imageUrl))})` : 'none',
    backgroundSize: 'cover', backgroundPosition: 'center', opacity: opacityValue / 100,
  };
}
