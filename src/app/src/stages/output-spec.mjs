// Renderer mirror of the verified production capability table. Kept in contract tests.
export const OUTPUT_SIZES = Object.freeze({
  '9:16': { '1080p':[1080,1920], '1440p':[1440,2560], '2160p':[2160,3840] },
  '16:9': { '1080p':[1920,1080], '1440p':[2560,1440], '2160p':[3840,2160] },
  '4:3': { '1080p':[1440,1080], '1440p':[1920,1440], '2160p':[2880,2160] },
  '1:1': { '1080p':[1080,1080], '1440p':[1440,1440], '2160p':[2160,2160] },
  '3:4': { '1080p':[1080,1440], '1440p':[1440,1920], '2160p':[2160,2880] },
});
export const OUTPUT_RESOLUTIONS = Object.freeze([
  {value:'1080p',label:'1080p'}, {value:'1440p',label:'1440p · 2K'}, {value:'2160p',label:'2160p · 4K'},
]);
export const OUTPUT_FRAME_RATES = Object.freeze([30,60]);
export function outputDimensions(aspect,resolution) {
  const size=OUTPUT_SIZES[aspect]?.[resolution];
  return size ? `${size[0]} × ${size[1]}` : '';
}
