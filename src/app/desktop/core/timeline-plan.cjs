const { normalizeProject, normalizeText, projectError } = require('./project-model.cjs');
const RATE = 48000;
function buildTimeline({ project: input, narrations, fps = 30 }) {
  const project = normalizeProject(input);
  if (fps !== 30) throw projectError('本阶段仅支持30fps输出。');
  let totalSamples = 0;
  const stages = [], cues = [], warnings = [];
  for (const stage of project.stages) {
    const audio = narrations instanceof Map ? narrations.get(stage.id) : narrations?.[stage.id];
    if (!audio || audio.sampleRate !== RATE || !Number.isSafeInteger(audio.sampleCount) || audio.sampleCount < 1 || !/^[a-f0-9]{64}$/.test(audio.key) || audio.text !== undefined && normalizeText(stage.text) !== audio.text) throw projectError('本段配音尚未准备或已失效。', stage.id, 'NARRATION_NOT_READY');
    const startSample = totalSamples, endSample = startSample + audio.sampleCount;
    if (!Number.isSafeInteger(endSample) || !Number.isSafeInteger(endSample * fps)) throw projectError('口播时间线超出安全长度。', stage.id);
    totalSamples = endSample;
    const speed = (stage.source.outSeconds-stage.source.inSeconds)/(audio.sampleCount/RATE);
    const warning = speed < .5 || speed > 2.5;
    if (warning) warnings.push({ stageId:stage.id, speed, code:'SPEED_OUT_OF_RANGE', message:'画面倍率超出0.5×–2.5×，可调整素材或口播。' });
    stages.push({ id:stage.id, key:audio.key, sampleCount:audio.sampleCount, startSample,endSample,startFrame:Math.floor(startSample*fps/RATE+.5),endFrame:0,speed,warning });
    for (const cue of audio.cues || []) {
      if (typeof cue.text !== 'string' || !Number.isSafeInteger(cue.startSample) || !Number.isSafeInteger(cue.endSample) || cue.startSample < 0 || cue.endSample <= cue.startSample || cue.endSample > audio.sampleCount) throw projectError('本段字幕时间信息无效。', stage.id);
      cues.push({ stageId:stage.id,text:cue.text,startSample:startSample+cue.startSample,endSample:startSample+cue.endSample });
    }
  }
  const totalFrames = Math.ceil(totalSamples*fps/RATE);
  stages.forEach((stage,index) => { stage.endFrame = stages[index+1]?.startFrame ?? totalFrames; if (stage.endFrame <= stage.startFrame) throw projectError('本段量化后为零帧，请补长或合并。',stage.id); });
  return { version:1,sampleRate:RATE,fps,totalSamples,totalFrames,stages,cues,warnings };
}
module.exports = { buildTimeline };
