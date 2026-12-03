'use strict';

const ASPECTS = Object.freeze(['9:16','16:9','4:3','1:1','3:4']);
const RESOLUTIONS = Object.freeze(['1080p','1440p','2160p']);
const FRAME_RATES = Object.freeze([30,60]);
const BASE_SIZES = Object.freeze({ '9:16':[1080,1920], '16:9':[1920,1080], '4:3':[1440,1080], '1:1':[1080,1080], '3:4':[1080,1440] });
const invalid = () => Object.assign(new Error('输出分辨率、帧率或画幅无效。'), {code:'INVALID_OUTPUT_SETTINGS'});
function outputSpec({videoAspect = '9:16', outputResolution = '1080p', outputFps = 30} = {}, {preview = false} = {}) {
  if (!ASPECTS.includes(videoAspect) || !RESOLUTIONS.includes(outputResolution) || !FRAME_RATES.includes(outputFps)) throw invalid();
  const scale = (preview ? 360 : Number(outputResolution.slice(0,-1))) / 1080;
  const [width,height] = BASE_SIZES[videoAspect].map(n=>n*scale);
  return {width,height,fps:outputFps};
}
function productionSettings(input = {}) {
  const settings = {voiceVolume:1,outputResolution:'1080p',outputFps:30,music:false,volume:.15,musicSpeed:1,musicFadeOut:1.5,...input};
  outputSpec(settings);
  if (typeof settings.music !== 'boolean' || ![[settings.voiceVolume,0,1],[settings.volume,0,.5],[settings.musicSpeed,.5,4],[settings.musicFadeOut,0,5]].every(([v,min,max])=>Number.isFinite(v)&&v>=min&&v<=max)) throw Object.assign(new Error('配音或音乐制作设置无效。'),{code:'INVALID_PRODUCTION_SETTINGS'});
  return settings;
}
module.exports = {ASPECTS,RESOLUTIONS,FRAME_RATES,BASE_SIZES,outputSpec,productionSettings};
