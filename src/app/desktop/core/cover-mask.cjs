const DEFAULT_COVER_MASK_MODE = 'bottom-gradient';
const DEFAULT_COVER_MASK_COLOR = '#000000';
const COVER_MASK_MODES = Object.freeze(['none', 'bottom-gradient', 'vignette', 'color', 'image', 'white', 'custom']);
const isImageCoverMask = mode => mode === 'image' || mode === 'custom';

module.exports = { DEFAULT_COVER_MASK_MODE, DEFAULT_COVER_MASK_COLOR, COVER_MASK_MODES, isImageCoverMask };
