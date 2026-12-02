const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {startElectronUiHarness}=require('./helpers/electron-ui-harness.cjs');
const {clickButton,selectOption,cardAction,ready,backCreate}=require('./ui-templates.cjs');
const dialogButtons={selector:'.el-dialog button'},messageButtons={selector:'.el-message-box button'};
async function connectionReady(ui){await ui.waitFor(()=>!!document.querySelector('#tts-api-key')&&[...document.querySelectorAll('.el-dialog button')].some(n=>n.textContent.trim()==='保存连接'&&!n.disabled));}
async function openLibrary(ui,type='配音'){await clickButton(ui,'素材库',{selector:'aside button'});await clickButton(ui,type,{selector:'.library-tabs button'});}
async function closeConnections(ui){await clickButton(ui,'关闭',dialogButtons);await ui.waitFor(()=>![...document.querySelectorAll('.el-dialog')].some(node=>node.getClientRects().length));}
async function confirmDelete(ui){await clickButton(ui,'删除',messageButtons);await ui.waitFor(()=>![...document.querySelectorAll('.el-message-box')].some(node=>node.getClientRects().length));}
async function main(){
 let ui=await startElectronUiHarness();const report={root:ui.root,checks:[],screenshots:[]};
 const key='ui-stage3-fake-key-never-in-snapshots',replacement=key+'-replacement';
 const secretFile=path.join(ui.root,'app-data','short-video-desktop','secrets.json');
 try{
  await ready(ui);await openLibrary(ui);await clickButton(ui,'新建配音配置');await ui.setInput('#config-name','外部音色预留');
  await clickButton(ui,'管理服务连接');await connectionReady(ui);
  await ui.setInput('#tts-connection-name','自用服务');await ui.setInput('#tts-base-url','https://api.example.com/v1');await ui.setInput('#tts-api-key',key);
  assert.equal(await ui.evaluate(()=>document.querySelector('#tts-api-key').type),'password');
  assert.ok(!await ui.evaluate(k=>document.body.innerText.includes(k),key));
  report.screenshots.push(await ui.screenshot('tts-connection-input.png'));
  await clickButton(ui,'保存连接',dialogButtons);await ui.waitFor(()=>Array.from(document.querySelectorAll('.studio-toast')).some(n=>n.innerText.includes('连接已保存')));
  assert.equal(await ui.evaluate(()=>document.querySelector('#tts-api-key').value),'');
  let connection=(await ui.evaluate(()=>window.studio.ttsListConnections())).items[0];assert.equal(connection.hasKey,true);assert.ok(!JSON.stringify(connection).includes(key));
  assert.ok((await fs.readFile(secretFile,'utf8')).includes(key));
  report.screenshots.push(await ui.screenshot('tts-connection-saved.png'));await closeConnections(ui);
  await selectOption(ui,'.voice-fields .el-select','第三方 API（未接入）');await ui.setInput('#tts-voice-id','speaker-demo-001');
  assert.ok(await ui.evaluate(()=>[...document.querySelectorAll('.sound-preview button')].some(n=>n.textContent.includes('试听音色')&&n.disabled)));
  report.screenshots.push(await ui.screenshot('tts-preset-unavailable.png'));
  await clickButton(ui,'保存配置');await ui.waitFor(()=>!document.querySelector('.editor-fields'));
  let library=await ui.evaluate(()=>window.studio.libraryList()),preset=library.configs.find(n=>n.name==='外部音色预留');
  assert.equal(preset.settings.provider,'connection');assert.equal(preset.settings.connectionId,connection.id);assert.ok(preset.unavailableReason);
  await clickButton(ui,'成套模板',{selector:'.library-tabs button'});await clickButton(ui,'新建成套模板');await ui.setInput('#template-name','第三方整套预留');
  await selectOption(ui,'.preset-copy .el-select','外部音色预留');await clickButton(ui,'保存模板');await ui.waitFor(()=>!document.querySelector('.template-editor'));
  library=await ui.evaluate(()=>window.studio.libraryList());const template=library.templates.find(n=>n.name==='第三方整套预留');assert.ok(template.unavailableReason);
  const disabled=await ui.evaluate(id=>{const card=document.querySelector('[data-template-id="'+id+'"]');return [...card.querySelectorAll('button')].filter(n=>['选用','设为默认'].includes(n.textContent.trim())).every(n=>n.disabled)},template.id);assert.equal(disabled,true);
  report.screenshots.push(await ui.screenshot('tts-template-unavailable.png'));await backCreate(ui);
  const before=(await ui.audit()).backendCalls.length;
  const denied=await ui.evaluate(id=>window.studio.previewVoice('zh-CN-XiaoxiaoNeural',1,{provider:'connection',connectionId:id}),connection.id);assert.equal(denied.code,'PROVIDER_UNAVAILABLE');
  assert.equal((await ui.audit()).backendCalls.length,before);
  const libraryFile=path.join(ui.root,'app-data','short-video-desktop','material-library','library.json');assert.ok(!(await fs.readFile(libraryFile,'utf8')).includes(key));
  report.checks.push('连接保存且不回填Key、预设与模板仅存引用、未接入不试听/套用/设默认且零后台');
  const root=ui.root;report.firstExit=await ui.close();ui=await startElectronUiHarness({root});await ready(ui);
  connection=(await ui.evaluate(()=>window.studio.ttsListConnections())).items[0];assert.equal(connection.hasKey,true);
  await openLibrary(ui);await cardAction(ui,'外部音色预留','编辑');await clickButton(ui,'管理服务连接');await connectionReady(ui);
  await selectOption(ui,'.connection-picker .el-select','自用服务（未接入）');assert.equal(await ui.evaluate(()=>document.querySelector('#tts-api-key').value),'');
  await ui.setInput('#tts-connection-name','自用服务改名');await clickButton(ui,'保存连接',dialogButtons);await ui.waitFor(()=>Array.from(document.querySelectorAll('.studio-toast')).some(n=>n.innerText.includes('连接已保存')));
  assert.ok((await fs.readFile(secretFile,'utf8')).includes(key));
  await clickButton(ui,'清除密钥',dialogButtons);await clickButton(ui,'保存连接',dialogButtons);await ui.waitFor(()=>document.querySelector('.tts-connections')?.innerText.includes('尚未保存密钥'));assert.ok(!(await fs.readFile(secretFile,'utf8')).includes(key));
  await ui.setInput('#tts-api-key',replacement);await clickButton(ui,'保存连接',dialogButtons);await ui.waitFor(()=>document.querySelector('#tts-api-key')?.value===''&&document.querySelector('.tts-connections')?.innerText.includes('已保存，不回填'));
  await clickButton(ui,'删除连接',dialogButtons);await confirmDelete(ui);await ui.waitFor(()=>Array.from(document.querySelectorAll('.studio-toast')).some(n=>n.innerText.includes('仍被配音预设或成套模板引用')));
  assert.ok((await fs.readFile(secretFile,'utf8')).includes(replacement));
  await ui.resize(826,614);report.screenshots.push(await ui.screenshot('tts-connection-minimum.png'));
  report.minimum=await ui.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,dialog:document.querySelector('.el-dialog').getBoundingClientRect().toJSON()}));assert.ok(report.minimum.scroll<=report.minimum.width+1);assert.ok(report.minimum.dialog.left>=0&&report.minimum.dialog.right<=report.minimum.width+1);
  await closeConnections(ui);await selectOption(ui,'.voice-fields .el-select','Edge TTS（默认）');
  await clickButton(ui,'试听音色');await ui.waitFor(()=>{const a=document.querySelector('.sound-preview audio');return a?.readyState>=2&&!a.paused},{timeoutMs:20000});
  report.screenshots.push(await ui.screenshot('tts-edge-preview.png'));await clickButton(ui,'保存配置');await ui.waitFor(()=>!document.querySelector('.editor-fields'));
  library=await ui.evaluate(()=>window.studio.libraryList());preset=library.configs.find(n=>n.id===preset.id);assert.equal(preset.settings.provider,undefined);assert.equal(preset.unavailableReason,'');
  await clickButton(ui,'成套模板',{selector:'.library-tabs button'});await cardAction(ui,'第三方整套预留','删除');await confirmDelete(ui);await ui.waitFor('!document.querySelector('+JSON.stringify('[data-template-id="'+template.id+'"]')+')');
  await clickButton(ui,'配音',{selector:'.library-tabs button'});await cardAction(ui,'外部音色预留','编辑');await clickButton(ui,'管理服务连接');await connectionReady(ui);await selectOption(ui,'.connection-picker .el-select','自用服务改名（未接入）');
  await clickButton(ui,'删除连接',dialogButtons);await confirmDelete(ui);await ui.waitFor(()=>Array.from(document.querySelectorAll('.studio-toast')).some(n=>n.innerText.includes('连接及保存的密钥已删除')));
  assert.deepEqual((await ui.evaluate(()=>window.studio.ttsListConnections())).items,[]);assert.ok(!(await fs.readFile(secretFile,'utf8')).includes(key));
  report.checks.push('重开持久化、Key保持/清除/替换、引用保护、移除引用后删除、最小尺寸、切回Edge真实受控试听');
  report.audit=await ui.assertIsolation();assert.deepEqual(report.audit.errors,[]);assert.ok(!JSON.stringify(report.audit).includes(key)&&!JSON.stringify(ui.logs()).includes(key));
 }catch(error){report.error=error.stack;report.failureAudit=await ui.audit();report.failureDom=await ui.evaluate(()=>document.body.innerText.slice(0,5000));console.error(JSON.stringify({root:ui.root,body:report.failureDom,errors:report.failureAudit.errors}));throw error;}
 finally{report.lastExit=await ui.close();report.logs=ui.logs();await fs.writeFile(path.join(report.root,'tts-ui-report.json'),JSON.stringify(report,null,2));}
 console.log(JSON.stringify({root:report.root,checks:report.checks,screenshots:report.screenshots.map(n=>n.file),exit:report.lastExit}));
}
if(require.main===module)main().catch(error=>{console.error(error.stack||error);process.exitCode=1});
module.exports={main};
