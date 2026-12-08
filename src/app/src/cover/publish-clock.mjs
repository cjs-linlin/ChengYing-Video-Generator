// The muxed preview uses the narration clock. Covers continue selecting a
// frame from the original source, never a frame from the low-resolution render.
export function originalFrameAt(project,timeline,seconds){
  if(!timeline?.stages?.length||!Number.isFinite(seconds))return null;
  const sample=Math.max(0,Math.min(timeline.totalSamples,seconds*48000));
  const row=timeline.stages.find(row=>sample<row.endSample)||timeline.stages.at(-1);
  const stage=project.stages.find(stage=>stage.id===row.id);
  if(!stage?.source||!Number.isFinite(row.speed)||row.speed<=0)return null;
  return {stageId:stage.id,sourceId:stage.source.token,seconds:Math.max(stage.source.inSeconds,Math.min(stage.source.outSeconds,stage.source.inSeconds+(sample-row.startSample)/48000*row.speed))};
}
export function previewSecondsAt(project,timeline,stageId,seconds){
  const stage=project.stages.find(stage=>stage.id===stageId),row=timeline?.stages?.find(row=>row.id===stageId);
  if(!stage?.source||!row||!Number.isFinite(seconds)||!Number.isFinite(row.speed)||row.speed<=0)return 0;
  return row.startSample/48000+(Math.max(stage.source.inSeconds,Math.min(stage.source.outSeconds,seconds))-stage.source.inSeconds)/row.speed;
}
