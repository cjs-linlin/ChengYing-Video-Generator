const { removeTimedFixture } = require('./helpers/timing-cleanup.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const {randomUUID,createHash} = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const {canonicalNarrationRequest,narrationKey} = require('../desktop/core/project-model.cjs');
const {normalizeSelection,normalizeVoiceSettings,selectionFromVoice} = require('../desktop/core/tts-selection.cjs');
const {createTtsConnections} = require('../desktop/tts-connections.cjs');
const {createNarrationService,validateArtifact} = require('../desktop/core/narration-service.cjs');
const {createRuntimeLocator} = require('../desktop/core/runtime-locator.cjs');
const {runBackend} = require('../desktop/core/backend-runner.cjs');
const exec = promisify(execFile);
const root = path.resolve(__dirname,'..');
const CANARY = 'fixture-secret-must-never-enter-manifest';
const baseInput = {text:'第一句。第二句！',voice:'zh-CN-XiaoxiaoNeural',rate:1,tts:{provider:'edge'}};
function fixtureRunner(spec,options){
  assert.ok(!JSON.stringify(spec.args).includes(CANARY));
  assert.ok(!JSON.stringify(options.input.request).includes(CANARY));
  return runBackend(spec,options);
}

test('完整中文Edge/音调合同与旧零音调key兼容；第三方模型/连接修订均进入key',()=>{
  const old = {version:1,provider:'edge',providerVersion:1,text:baseInput.text,voice:baseInput.voice,ratePercent:0,sampleRate:48000,channels:1,sampleFormat:'s16le',eventVersion:1};
  assert.equal(narrationKey(baseInput),createHash('sha256').update(JSON.stringify(old)).digest('hex'));
  assert.deepEqual(normalizeSelection({provider:'edge',pitch:0}),{provider:'edge'});
  assert.equal(narrationKey({...baseInput,tts:{provider:'edge',pitch:0}}),narrationKey(baseInput));
  assert.notEqual(narrationKey({...baseInput,tts:{provider:'edge',pitch:-10}}),narrationKey(baseInput));
  assert.equal(selectionFromVoice({voice:baseInput.voice,rate:1,pitch:5}).pitch,5);
  for(const voice of ['zh-CN-liaoning-XiaobeiNeural','zh-CN-shaanxi-XiaoniNeural','zh-HK-HiuMaanNeural','zh-TW-HsiaoChenNeural','wuu-CN-XiaotongNeural','yue-CN-XiaoMinNeural'])assert.equal(normalizeVoiceSettings({voice}).voice,voice);
  for(const pitch of [-11,11,.5,'1',NaN])assert.throws(()=>normalizeSelection({provider:'edge',pitch}),{code:'INVALID_TTS'});
  const input={...baseInput,voice:'alex',tts:{provider:'connection',connectionId:randomUUID(),connectionRevision:2}};
  const canonical=canonicalNarrationRequest(input);
  assert.equal(canonical.model,'FunAudioLLM/CosyVoice2-0.5B');assert.equal(canonical.provider,'siliconflow');
  assert.notEqual(narrationKey(input),narrationKey({...input,tts:{...input.tts,connectionRevision:3}}));
  assert.notEqual(narrationKey(input),narrationKey({...input,tts:{...input.tts,model:'fishaudio/fish-speech-1.5'}}));
  assert.throws(()=>normalizeSelection({...input.tts,apiKey:CANARY}),{code:'INVALID_TTS'});
});

test('旧reserved不迁移；SilFlow秘密仅本地私有resolve，新修订拒绝旧绑定',async t=>{
  const folder=await fs.mkdtemp(path.join(root,'tests','.cache','tts-upgrade-'));
  t.after(()=>removeTimedFixture(folder,{recursive:true,force:true}));
  const store=createTtsConnections(folder);
  const old=await store.save({name:'旧连接',baseUrl:'https://old.invalid/v1',keyAction:'set',apiKey:CANARY});
  const before=await fs.readFile(path.join(folder,'secrets.json'));
  assert.equal((await store.list())[0].provider,'reserved');assert.deepEqual(await fs.readFile(path.join(folder,'secrets.json')),before);
  await assert.rejects(store.resolve(old.id),{code:'CONNECTION_UNAVAILABLE'});
  const item=await store.save({id:old.id,expectedRevision:1,provider:'siliconflow',name:'硅基连接',baseUrl:'https://api.siliconflow.cn/v1',keyAction:'keep'});
  assert.equal(item.implemented,true);assert.ok(!JSON.stringify(item).includes(CANARY));
  assert.equal((await store.resolve(item.id)).apiKey,CANARY);
  const service=createNarrationService({userDataDir:folder,runtime:{},resolveConnection:id=>store.resolve(id),runner:()=>{throw Error('must not run stale connection');}});
  await assert.rejects(service.prepare({...baseInput,voice:'alex',tts:{provider:'connection',connectionId:item.id,connectionRevision:1}}),{code:'REVISION_CONFLICT'});
  await service.close();
  for(const baseUrl of ['http://remote.invalid/v1','https://api.siliconflow.cn/v1/secret','https://api.siliconflow.cn/v1?api_key='+CANARY])await assert.rejects(store.save({name:'非法地址',provider:'siliconflow',baseUrl,keyAction:'set',apiKey:CANARY}),{code:'INVALID_CONNECTION'});
});

test('本地HTTP实配音合同：逐句真实PCM、缓存、严格边界、凭据stdin隔离和失败不泄密',async t=>{
  const folder=await fs.mkdtemp(path.join(root,'tests','.cache','tts-http-'));
  let server,service;
  t.after(async()=>{await service?.close();if(server?.listening)await new Promise(done=>server.close(done));await removeTimedFixture(folder,{recursive:true,force:true});});
  const runtime=createRuntimeLocator({appRoot:root});
  const mp3=path.join(folder,'fixture.mp3');
  await exec(runtime.tool('ffmpeg'),['-nostdin','-v','error','-f','lavfi','-i','sine=frequency=340:duration=0.321','-c:a','libmp3lame',mp3],{windowsHide:true});
  const bytes=await fs.readFile(mp3),calls=[];let fail=false;
  server=http.createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part;
    calls.push({url:req.url,auth:req.headers.authorization,body:JSON.parse(raw)});
    if(fail){res.writeHead(401,{'Content-Type':'application/json'});res.end(JSON.stringify({error:CANARY}));}
    else{res.writeHead(200,{'Content-Type':'audio/mpeg'});res.end(bytes);}
  });
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
  const connectionId=randomUUID();
  service=createNarrationService({userDataDir:folder,runtime,runner:fixtureRunner,resolveConnection:async()=>({provider:'siliconflow',baseUrl,apiKey:CANARY,revision:1})});
  const input={text:'😀第一句。第二句！',voice:'alex',rate:1.25,tts:{provider:'connection',connectionId,connectionRevision:1}};
  const artifact=await service.prepare(input);
  assert.equal(calls.length,2);assert.equal(calls[0].url,'/v1/audio/speech');assert.equal(calls[0].auth,'Bearer '+CANARY);
  assert.deepEqual(calls.map(call=>call.body.input),['😀第一句。','第二句！']);
  assert.equal(calls[0].body.voice,'FunAudioLLM/CosyVoice2-0.5B:alex');assert.equal(calls[0].body.speed,1.25);
  const events=JSON.parse(await fs.readFile(artifact.eventsPath,'utf8'));
  assert.equal(events.timingSource,'sentence-synthesis');assert.deepEqual(events.words,[]);assert.deepEqual(events.rawEvents,[]);
  assert.equal(events.sentences[0].charEnd,6);assert.equal(events.splitPoints[0].sample,events.sentences[0].endSample);
  assert.equal(events.sentences.at(-1).endSample,artifact.sampleCount);
  for(const file of [artifact.manifestPath,artifact.eventsPath]){const raw=await fs.readFile(file,'utf8');assert.ok(!raw.includes(CANARY));assert.ok(!raw.includes(baseUrl));}
  assert.equal((await service.prepare(input)).cacheHit,true);assert.equal(calls.length,2);
  const changed=structuredClone(events);changed.sentences[1].startSample++;
  await fs.writeFile(artifact.eventsPath,JSON.stringify(changed));
  await assert.rejects(validateArtifact(artifact));
  fail=true;
  await assert.rejects(service.prepare({...input,text:'失败测试。'}),error=>!error.message.includes(CANARY)&&!error.message.includes(baseUrl));
});
