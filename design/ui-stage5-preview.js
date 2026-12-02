'use strict';
// Design-only interactions. Speech timing/cache are fixtures; video playback is local and real.
// No production IPC, Edge request, task mutation, file upload or persistent storage.
const clone = value => JSON.parse(JSON.stringify(value));
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + window.STUDIO_PREVIEW_ICONS[name] + '</svg>';
const sentences = text => (text.match(/[^。！？!?\n]+[。！？!?]?/g) || []).map(x => x.trim()).filter(Boolean);
const assets = new Map([
  ['demo-a', {id:'demo-a', name:'录屏工具演示.mp4', url:'assets/stage5-demo-a.mp4', seconds:26}],
  ['demo-b', {id:'demo-b', name:'动态画面示例.mp4', url:'assets/stage5-demo-b.mp4', seconds:14}],
]);
const base = [
  {id:'s1',label:'准备阶段',text:'先打开录屏工具。选择需要录制的窗口。',asset:'demo-a',start:0,end:6,seconds:5.2,fixtureSeconds:5.2,status:'ready'},
  {id:'s2',label:'操作阶段',text:'接着调整画面范围。点击开始录制。',asset:'demo-a',start:6,end:10.4,seconds:6.4,fixtureSeconds:6.4,status:'ready'},
  {id:'s3',label:'导出阶段',text:'最后检查录制内容。保存并导出视频。',asset:'demo-a',start:10.4,end:17.6,seconds:4.8,fixtureSeconds:4.8,status:'ready'},
];
const state = {stages:[],selected:'s2',scene:'overview',voice:'zh-CN-XiaoxiaoNeural',rate:1,showTags:true,tagPosition:'left',style:'white',edit:null,history:[],future:[],cache:{},calls:{},serial:0,clipboard:null};
const dropdowns = {
  scene:{label:'预览场景', options:[['overview','三轨总览'],['edit','行内编辑'],['six','六段布局'],['many','多段横滑'],['loading','配音加载'],['failure','失败重试'],['speed','异常倍率'],['empty','缺项状态']]},
  voice:{label:'配音音色', options:[['zh-CN-XiaoxiaoNeural','晓晓 · 普通话'],['zh-CN-YunxiNeural','云希 · 普通话']]},
  rate:{label:'配音语速', options:[['0.85','0.85×'],['1','1.00×'],['1.15','1.15×']]},
  tagPosition:{label:'标签全局位置', options:[['left','顶部左侧'],['center','顶部居中'],['right','顶部右侧']]},
};
const jobs = new Map();
let popup = null, toastTimer, videoImportToken = 0, pendingImport = null;
const stageById = id => state.stages.find(s => s.id === id);
const selected = () => stageById(state.selected) || state.stages[0];
const stageNumber = s => state.stages.indexOf(s) + 1;
const key = s => JSON.stringify([s.text.trim(),state.voice,state.rate]);
const duration = s => s.status === 'ready' && Number.isFinite(s.seconds) ? s.seconds : null;
const sourceSeconds = s => s.asset ? Math.max(0,s.end-s.start) : null;
const speed = s => duration(s) && sourceSeconds(s) ? sourceSeconds(s)/duration(s) : null;
const outOfRange = s => speed(s) !== null && (speed(s)<.5-1e-9 || speed(s)>2.5+1e-9);
const missing = s => !s.asset || !s.text.trim() || state.showTags && !s.label.trim();
const canContinue = () => !state.stages.some(s => missing(s) || s.status !== 'ready');
const formatSeconds = s => s === null ? '待准备' : s.toFixed(1)+' 秒';
const clock = s => String(Math.floor(s/60)).padStart(2,'0')+':'+String(Math.floor(s%60)).padStart(2,'0');
const audioStatus = s => ({ready:'配音就绪',stale:'待更新',loading:'生成中…',failed:'配音失败',empty:'待填写'})[s.status];
function starts() { let offset=0; return state.stages.map(s => { const start=offset; offset=offset!==null && duration(s)!==null ? offset+s.seconds : null; return start; }); }
function total() { return state.stages.some(s => duration(s)===null) ? null : state.stages.reduce((n,s)=>n+s.seconds,0); }
function snapshot() { return clone({stages:state.stages,selected:state.selected}); }
function remember() { state.history.push(snapshot()); if(state.history.length>30)state.history.shift();state.future=[]; }
function rebuildCache() { for(const s of state.stages)if(s.status==='ready')state.cache[key(s)]=s.seconds; }
function notify(message) { document.querySelector('#feedback').innerHTML='<div class="toast" role="status">'+esc(message)+'</div>';clearTimeout(toastTimer);toastTimer=setTimeout(()=>document.querySelector('#feedback').replaceChildren(),1800); }
function btn(action,label,name,extra='') { return '<button class="button icon-button" data-action="'+action+'" aria-label="'+esc(label)+'" title="'+esc(label)+'" '+extra+'>'+icon(name)+'</button>'; }
function combo(name,disabled=false) { const d=dropdowns[name],value=String(state[name]);return '<button class="combo" type="button" role="combobox" aria-haspopup="listbox" aria-expanded="false" aria-controls="options-'+name+'" aria-label="'+d.label+'" data-combo="'+name+'" '+(disabled?'disabled':'')+'><span>'+esc(d.options.find(x=>x[0]===value)?.[1]||value)+'</span>'+icon('chevron')+'</button>'; }
function reset(scene='overview') {
  ++videoImportToken;pendingImport=null;for(const t of jobs.values())clearTimeout(t);jobs.clear();closePopup();
  Object.assign(state,{stages:clone(base),selected:'s2',scene,voice:'zh-CN-XiaoxiaoNeural',rate:1,showTags:true,tagPosition:'left',style:'white',edit:null,history:[],future:[],cache:{},calls:{},serial:0,clipboard:null});
  if(scene==='six'||scene==='many') {const count=scene==='six'?6:10;for(let i=3;i<count;i++)state.stages.push({...clone(base[i%3]),id:'s'+(i+1),label:'阶段 '+(i+1)});}
  rebuildCache();
  if(scene==='loading'||scene==='failure'){state.stages[1].status=scene==='loading'?'loading':'failed';state.stages[1].seconds=null;}
  if(scene==='speed')state.stages[1].end=25.2;
  if(scene==='empty')state.stages[1]={...state.stages[1],label:'',text:'',asset:null,start:0,end:0,seconds:null,status:'empty'};
  render();if(scene==='edit')beginEdit('s2','text');
}
function narrationMeta(s) { return '<span>'+(s.status==='loading'?'<i class="processing-dot"></i>':'')+(s.status==='ready'?s.seconds.toFixed(1)+' 秒':audioStatus(s))+'</span>'+(s.status==='ready'?'<button class="inline-action" data-action="audition" data-id="'+s.id+'" title="试听本段" aria-label="试听阶段 '+stageNumber(s)+'">'+icon('volume')+'</button>':['failed','stale'].includes(s.status)?'<button class="inline-action" data-action="prepare" data-id="'+s.id+'">'+(s.status==='failed'?'重试':'更新')+'</button>':''); }
function editable(s,field) { const value=s[field];return '<span class="cell-copy '+(!value?'cell-muted':'')+'" data-edit="'+field+'" data-id="'+s.id+'" role="button" tabindex="0" title="点击编辑；回车或失焦保存">'+esc(value||(field==='label'?'填写标签':'填写口播稿'))+'</span>'; }
function stageColumn(s,i,start) {
  return '<article class="stage-column '+(s.id===state.selected?'active':'')+'" data-stage-id="'+s.id+'"><header class="stage-header"><button class="stage-select" data-action="select" data-id="'+s.id+'">阶段 '+(i+1)+'</button><span class="stage-start">'+(start===null?'待计算':start.toFixed(1)+'s')+'</span></header><div class="stage-rows">'+
    '<div class="track-cell tag-cell">'+editable(s,'label')+'</div>'+
    '<div class="track-cell video-cell '+(!s.asset?'empty-video':'')+'" tabindex="0" role="button" data-action="video" data-id="'+s.id+'" aria-label="'+(s.asset?'预览阶段 '+(i+1)+' 视频':'添加阶段 '+(i+1)+' 本地视频')+'"><span class="clip-thumb">'+icon('video')+'</span><span class="clip-label"><strong>'+(s.asset?'片段 '+(i+1):'添加视频')+'</strong><small>'+(s.asset?'原片 '+sourceSeconds(s).toFixed(1)+' 秒':'本地文件')+'</small></span><span class="speed"></span><button class="clip-more" data-action="video-menu" data-id="'+s.id+'" aria-label="阶段 '+(i+1)+' 视频操作" title="替换 / 复制 / 粘贴">'+icon('more')+'</button></div>'+
    '<div class="track-cell narration-cell">'+editable(s,'text')+'<div class="narration-meta">'+narrationMeta(s)+'</div></div></div></article>';
}
function voiceNote(s) {
  if(s.status==='loading')return '<div class="note"><i class="processing-dot"></i>本段正在配音<button class="text-button" data-action="cancel-speech" data-id="'+s.id+'">取消</button></div>';
  if(s.status==='failed')return '<div class="note error">网络中断，本段配音失败<button class="text-button" data-action="prepare" data-id="'+s.id+'">重试本段</button></div>';
  if(s.status==='stale')return '<div class="note">仅本段配音待更新</div>';
  if(outOfRange(s))return '<div class="note warning">画面 '+speed(s).toFixed(2)+'×，超出 0.5×–2.5×<div class="note-actions"><button class="text-button" data-action="replace" data-id="'+s.id+'">替换视频</button><button class="text-button" data-action="edit-text" data-id="'+s.id+'">修改口播</button></div></div>';
  return '';
}
function render() {
  closePopup();const oldVideo=document.querySelector('#preview-video'),oldScroll=document.querySelector('.stage-viewport')?.scrollLeft||0;
  document.querySelector('#app').innerHTML='<div class="window"><aside class="sidebar"><div class="brand"><span class="brand-mark">'+icon('logo')+'</span><div><strong>视频生产</strong><small>VIDEO STUDIO</small></div></div><nav class="nav" aria-label="主导航"><button class="active" data-action="nav">'+icon('home')+'首页</button><button data-action="nav">'+icon('library')+'素材库</button><button data-action="nav">'+icon('settings')+'设置</button></nav><div class="sidebar-foot">本地制作，安心创作</div></aside><div class="window-controls" aria-label="窗口控制示意"><span>—</span><span>□</span><span>×</span></div><main class="main"><header class="toolbar"><h1>录屏工具使用指南</h1><span class="preview-badge">设计预览 · 配音模拟</span><div class="scene-combo">'+combo('scene')+'</div><button class="button primary" data-action="next">下一步'+icon('chevron')+'</button></header>'+
    '<div class="workspace"><div class="preview-area"><div class="phone"><div class="phone-screen"><video id="preview-video" muted playsinline preload="metadata"></video><div class="empty-player">'+icon('video')+'本段尚无视频</div><span class="phone-tag"></span><div class="phone-subtitle"></div><div class="phone-controls"><input class="scrub" type="range" min="0" max="1000" value="0" step="1" aria-label="本段播放进度"><div class="phone-control-row"><button data-action="play" aria-label="播放本段视频">'+icon('play')+'</button><span class="play-clock">00:00 / 00:00</span><button data-action="fullscreen" aria-label="全屏预览">'+icon('aspect')+'</button></div></div></div></div><span class="player-caption"></span></div>'+
    '<section class="panel audio-panel" aria-label="配音配置"><header class="panel-title"><h2>配音</h2><span class="help" title="按阶段缓存；这里只模拟配音状态与时长。">?</span></header><div class="panel-scroll"><div class="field"><span>音色</span>'+combo('voice')+'</div><div class="field"><span>语速</span>'+combo('rate')+'</div><div class="stage-status"></div><div id="voice-note"></div></div><div class="panel-bottom"><button class="button primary stretch" data-action="prepare-all">'+icon('mic')+'<span>准备待更新配音</span></button><small>仅处理待更新阶段</small></div></section>'+
    '<section class="panel visual-panel" aria-label="字幕与标签"><h2>字幕与标签</h2><div class="panel-scroll"><div class="style-tiles" aria-label="字幕样式">'+[['white','极简白字'],['mask','底衬模板'],['yellow','描边黄字']].map(x=>'<button class="style-tile '+x[0]+' '+(state.style===x[0]?'active':'')+'" data-action="style" data-value="'+x[0]+'">'+x[1]+'</button>').join('')+'</div><div class="divider"></div><div class="switch-row"><span>阶段标签</span><button class="switch '+(state.showTags?'on':'')+'" role="switch" aria-checked="'+state.showTags+'" aria-label="显示阶段标签" data-action="toggle-tags"></button></div><div class="field"><span>全局位置</span>'+combo('tagPosition',!state.showTags)+'</div></div><div class="selection-summary"></div></section></div>'+
    '<section class="panel timeline" aria-label="三轨阶段编辑"><div class="timeline-toolbar">'+btn('split','按口播句界拆阶段','scissors')+btn('delete','删除当前阶段','trash')+'<span class="tool-divider"></span>'+btn('undo','撤销','undo')+btn('redo','重做','redo')+'<span class="tool-divider"></span>'+btn('copy','复制视频 Ctrl+C','copy')+btn('paste','粘贴视频 Ctrl+V','paste')+'<span class="spacer"></span><span class="timeline-summary"></span><div class="scroll-arrows">'+btn('scroll-left','向左查看阶段','chevron')+btn('scroll-right','向右查看阶段','chevron')+'</div></div><div class="timeline-body"><div class="track-labels"><span>标签轨</span><span>视频轨</span><span>配音轨</span></div><div class="stage-viewport" tabindex="0" aria-label="阶段轨道，超宽时滚轮横向查看"><div class="stage-list '+(state.stages.length<=6?'fit':'overflow')+'" style="--count:'+state.stages.length+'">'+state.stages.map((s,i)=>stageColumn(s,i,starts()[i])).join('')+'</div></div><button class="add-stage" data-action="add" title="添加阶段">'+icon('plus')+'<span>阶段</span></button></div></section><input hidden id="video-file" type="file" accept="video/*"></main></div>';
  const placeholder=document.querySelector('#preview-video');if(oldVideo)placeholder.replaceWith(oldVideo);
  const player=document.querySelector('#preview-video');if(!oldVideo){player.addEventListener('timeupdate',updateClock);player.addEventListener('play',updateClock);player.addEventListener('pause',updateClock);player.addEventListener('loadedmetadata',seekSelected);player.addEventListener('error',()=>notify('视频无法播放，请换一个兼容文件。'));}
  const viewport=document.querySelector('.stage-viewport');viewport.scrollLeft=oldScroll;
  viewport.addEventListener('wheel',e=>{if(viewport.scrollWidth<=viewport.clientWidth+1)return;e.preventDefault();viewport.scrollLeft+=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;},{passive:false});
  viewport.addEventListener('scroll',syncArrows);refreshDerived();syncPlayer();requestAnimationFrame(syncArrows);
}
function refreshDerived() {
  const s=selected(),offsets=starts(),unready=state.stages.filter(x=>x.status!=='ready'||missing(x)).length,warnings=state.stages.filter(outOfRange).length;
  document.querySelector('[data-action="next"]').disabled=!canContinue();
  document.querySelector('.stage-status').innerHTML='<span>阶段 '+stageNumber(s)+'</span><span>'+audioStatus(s)+'</span>';
  document.querySelector('#voice-note').innerHTML=voiceNote(s);
  document.querySelector('.selection-summary').innerHTML='<span>当前阶段 '+stageNumber(s)+'</span><span>口播 '+formatSeconds(duration(s))+'</span>';
  document.querySelector('.timeline-summary').textContent=unready?unready+' 个阶段待准备':warnings?warnings+' 段倍率需关注':'总时长 '+formatSeconds(total());
  document.querySelector('.timeline-summary').className='timeline-summary '+(unready?'error':warnings?'warning':'');
  const prepare=document.querySelector('[data-action="prepare-all"]');prepare.disabled=!unready||state.stages.some(x=>x.status==='loading'||missing(x));prepare.querySelector('span').textContent=unready?'准备待更新配音':'配音已准备';
  document.querySelector('[data-action="split"]').disabled=duration(s)===null||sentences(s.text).length<2;
  document.querySelector('[data-action="delete"]').disabled=state.stages.length<2;
  document.querySelector('[data-action="undo"]').disabled=!state.history.length;document.querySelector('[data-action="redo"]').disabled=!state.future.length;
  document.querySelector('[data-action="copy"]').disabled=!s.asset;document.querySelector('[data-action="paste"]').disabled=!state.clipboard;
  state.stages.forEach((x,i)=>{const col=document.querySelector('[data-stage-id="'+x.id+'"]');col.classList.toggle('active',x.id===s.id);col.querySelector('.stage-start').textContent=offsets[i]===null?'待计算':offsets[i].toFixed(1)+'s';const rate=col.querySelector('.speed');rate.hidden=!x.asset;rate.className='speed '+(outOfRange(x)?'warning':'');rate.textContent=speed(x)===null?'—':speed(x).toFixed(2)+'×';const cell=col.querySelector('.narration-cell');cell.classList.toggle('failed',x.status==='failed');cell.classList.toggle('loading',x.status==='loading');const meta=col.querySelector('.narration-meta');const html=narrationMeta(x);if(meta.innerHTML!==html)meta.innerHTML=html;});
  const tag=document.querySelector('.phone-tag');tag.hidden=!state.showTags;tag.className='phone-tag '+state.tagPosition;tag.textContent=s.label||'标签未填写';
  const subtitle=document.querySelector('.phone-subtitle');subtitle.className='phone-subtitle '+state.style;subtitle.textContent=sentences(s.text)[0]||'字幕预览';
  document.querySelector('.player-caption').textContent='阶段 '+stageNumber(s)+' · '+(assets.get(s.asset)?.name||'等待添加视频');
}
function seekSelected() {const p=document.querySelector('#preview-video'),s=selected();if(s.asset&&p.readyState>=1){p.currentTime=Math.min(s.start,Math.max(0,p.duration-.01));updateClock();}}
function syncPlayer(autoplay=false) {
  const p=document.querySelector('#preview-video'),s=selected(),asset=assets.get(s.asset),changed=p.dataset.stage!==s.id||p.dataset.asset!==s.asset||Number(p.dataset.start)!==s.start||Number(p.dataset.end)!==s.end;
  p.hidden=!asset;document.querySelector('.empty-player').hidden=!!asset;document.querySelector('.phone-controls').hidden=!asset;
  if(!asset){p.pause();p.removeAttribute('src');p.load();p.dataset.stage=s.id;p.dataset.asset='';return;}
  if(changed){p.pause();const same=p.dataset.asset===s.asset;p.dataset.stage=s.id;p.dataset.asset=s.asset;p.dataset.start=String(s.start);p.dataset.end=String(s.end);if(!same){p.src=asset.url;p.load();}else seekSelected();}
  if(autoplay)p.play().catch(()=>{});updateClock();
}
function updateClock() {const p=document.querySelector('#preview-video'),s=selected();if(!p||!s.asset)return;if(p.currentTime>=s.end-.015&&!p.paused){p.pause();p.currentTime=s.end;}const pos=Math.max(0,Math.min(sourceSeconds(s),p.currentTime-s.start));document.querySelector('.play-clock').textContent=clock(pos)+' / '+clock(sourceSeconds(s));const scrub=document.querySelector('.scrub');scrub.value=Math.round(pos/sourceSeconds(s)*1000);document.querySelector('[data-action="play"]').innerHTML=icon(p.paused?'play':'pause');}
function beginEdit(id,field) {
  if(state.edit?.id===id&&state.edit.field===field)return;commitEdit();closePopup();state.selected=id;const s=stageById(id),cell=document.querySelector('[data-edit="'+field+'"][data-id="'+id+'"]');if(!cell)return;
  state.edit={id,field,before:s[field]};cell.classList.add('editing');cell.removeAttribute('role');cell.tabIndex=-1;
  cell.innerHTML=field==='label'?'<input class="inline-editor" maxlength="30" aria-label="阶段标签" value="'+esc(s[field])+'">':'<textarea class="inline-editor" maxlength="5000" aria-label="阶段口播稿">'+esc(s[field])+'</textarea>';
  const input=cell.querySelector('.inline-editor');input.addEventListener('blur',()=>commitEdit());input.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();commitEdit(true);}else if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();commitEdit();}});input.focus();input.setSelectionRange(input.value.length,input.value.length);refreshDerived();syncPlayer();
}
function commitEdit(cancel=false) {
  const edit=state.edit;if(!edit)return;const cell=document.querySelector('[data-edit="'+edit.field+'"][data-id="'+edit.id+'"]'),s=stageById(edit.id);const value=cancel?edit.before:(cell?.querySelector('.inline-editor')?.value??edit.before).trim();state.edit=null;
  if(s&&value!==edit.before){remember();s[edit.field]=value;if(edit.field==='text'){clearTimeout(jobs.get(s.id));jobs.delete(s.id);s.requestToken=++state.serial;s.status=value?'stale':'empty';s.seconds=null;}}
  if(cell&&s){cell.classList.remove('editing');cell.classList.toggle('cell-muted',!s[edit.field]);cell.setAttribute('role','button');cell.tabIndex=0;cell.textContent=s[edit.field]||(edit.field==='label'?'填写标签':'填写口播稿');}
  refreshDerived(); // Only patch the edited cell and derived fields; preserve a pending click elsewhere.
}
function syncArrows() {const v=document.querySelector('.stage-viewport');if(!v)return;const more=v.scrollWidth>v.clientWidth+1;document.querySelector('.scroll-arrows').hidden=!more;document.querySelector('[data-action="scroll-left"]').disabled=v.scrollLeft<1;document.querySelector('[data-action="scroll-right"]').disabled=v.scrollLeft+v.clientWidth>=v.scrollWidth-1;}
function selectVideo(id,autoplay=false) {commitEdit();state.selected=id;refreshDerived();syncPlayer(autoplay);}
function closePopup(restore=false) {if(!popup)return;const anchor=popup.anchor;popup=null;document.querySelector('#overlay').replaceChildren();if(anchor?.isConnected){anchor.setAttribute('aria-expanded','false');if(restore)anchor.focus();}}
function placePopup(anchor) {const panel=document.querySelector('.popover'),r=anchor.getBoundingClientRect(),height=panel.offsetHeight,width=Math.min(Math.max(r.width,188),innerWidth-24);panel.style.width=width+'px';panel.style.left=Math.max(12,Math.min(r.left,innerWidth-width-12))+'px';panel.style.top=(r.bottom+6+height>innerHeight-12?Math.max(12,r.top-height-6):r.bottom+6)+'px';}
function openCombo(anchor,initialKey) {
  closePopup();const name=anchor.dataset.combo,d=dropdowns[name],current=d.options.findIndex(x=>x[0]===String(state[name]));popup={type:'combo',name,anchor,index:Math.max(0,current)};anchor.setAttribute('aria-expanded','true');
  document.querySelector('#overlay').innerHTML='<div class="popover options" id="options-'+name+'" role="listbox" aria-label="'+d.label+'">'+d.options.map((x,i)=>'<button class="option" role="option" aria-selected="'+(i===current)+'" tabindex="-1" data-option="'+i+'"><span>'+esc(x[1])+'</span><span class="check">'+(i===current?'✓':'')+'</span></button>').join('')+'</div>';placePopup(anchor);if(initialKey==='Home')popup.index=0;if(initialKey==='End')popup.index=d.options.length-1;document.querySelectorAll('[data-option]')[popup.index].focus();
}
function chooseOption(index) {const p=popup,value=dropdowns[p.name].options[index][0];closePopup();if(p.name==='scene'){reset(value);document.querySelector('[data-combo="scene"]').focus();return;}state[p.name]=p.name==='rate'?Number(value):value;if(p.name==='voice'||p.name==='rate'){for(const t of jobs.values())clearTimeout(t);jobs.clear();for(const s of state.stages){const cached=state.cache[key(s)];s.seconds=cached??null;s.status=cached!==undefined?'ready':s.text?'stale':'empty';delete s.requestToken;}}render();document.querySelector('[data-combo="'+p.name+'"]').focus();}
function openVideoMenu(anchor,id) {selectVideo(id);closePopup();const s=stageById(id);popup={type:'video',anchor,id};document.querySelector('#overlay').innerHTML='<div class="popover video-menu" role="menu" aria-label="视频操作"><button role="menuitem" data-action="replace" data-id="'+id+'">'+icon('upload')+'选择本地视频</button><button role="menuitem" data-action="sample" data-id="'+id+'">'+icon('video')+'切换示例视频</button><div class="divider"></div><button role="menuitem" data-action="copy" data-id="'+id+'" '+(!s.asset?'disabled':'')+'>'+icon('copy')+'复制视频<kbd>Ctrl+C</kbd></button><button role="menuitem" data-action="paste" data-id="'+id+'" '+(!state.clipboard?'disabled':'')+'>'+icon('paste')+'粘贴视频<kbd>Ctrl+V</kbd></button></div>';placePopup(anchor);document.querySelector('.video-menu button').focus();}
function copyVideo(id=state.selected) {const s=stageById(id);if(!s?.asset)return;state.clipboard={asset:s.asset,start:s.start,end:s.end};refreshDerived();notify('已复制视频，可粘贴到任一阶段。');return JSON.stringify(state.clipboard);}
function validVideo(payload) {return payload&&assets.has(payload.asset)&&Number.isFinite(payload.start)&&Number.isFinite(payload.end)&&payload.start>=0&&payload.end>payload.start&&payload.end<=assets.get(payload.asset).seconds+.01;}
function pasteVideo(id=state.selected,payload=state.clipboard) {if(!validVideo(payload)){notify('请先复制一个阶段的视频。');return;}commitEdit();const s=stageById(id);if(!s)return;remember();Object.assign(s,{asset:payload.asset,start:payload.start,end:payload.end});state.selected=id;render();document.querySelector('.video-cell[data-id="'+id+'"]').focus();notify('视频已粘贴，标签和口播保持不变。');}
function replaceAsset(id,asset) {const s=stageById(id);if(!s)return;remember();Object.assign(s,{asset:asset.id,start:0,end:asset.seconds});state.selected=id;render();document.querySelector('.video-cell[data-id="'+id+'"]').focus();notify('已替换视频，配音缓存保留。');}
async function importFile(file,id) {if(!file||!file.type.startsWith('video/')){notify('请选择视频文件。');return;}const token=++videoImportToken,url=URL.createObjectURL(file);pendingImport={id,name:file.name};notify('正在读取本地视频…');const probe=document.createElement('video');probe.preload='metadata';probe.muted=true;let timer;try{await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(Error('读取超时')),8000);probe.onloadedmetadata=resolve;probe.onerror=()=>reject(Error('无法识别此视频'));probe.src=url;});if(token!==videoImportToken)return;if(!Number.isFinite(probe.duration)||probe.duration<=0)throw Error('视频时长无效');const asset={id:'local-'+(++state.serial),name:file.name,url,seconds:probe.duration};assets.set(asset.id,asset);replaceAsset(id,asset);}catch(e){if(token===videoImportToken)notify(e.message+'，请更换视频。');}finally{clearTimeout(timer);probe.removeAttribute('src');probe.load();if(![...assets.values()].some(a=>a.url===url))URL.revokeObjectURL(url);if(token===videoImportToken)pendingImport=null;}}
function prepare(id) {const s=stageById(id);if(!s||!s.text.trim()||s.status==='loading')return;const requestKey=key(s),token=++state.serial;if(Object.hasOwn(state.cache,requestKey)&&s.status!=='failed'){s.status='ready';s.seconds=state.cache[requestKey];refreshDerived();return;}state.calls[id]=(state.calls[id]||0)+1;s.status='loading';s.seconds=null;s.requestToken=token;refreshDerived();const timer=setTimeout(()=>{jobs.delete(id);const current=stageById(id);if(!current||current.requestToken!==token||key(current)!==requestKey)return;current.status='ready';current.seconds=current.fixtureSeconds||4.8;state.cache[requestKey]=current.seconds;delete current.requestToken;refreshDerived();},1100);jobs.set(id,timer);}
function restoreHistory(direction) {commitEdit();const from=direction==='undo'?state.history:state.future,to=direction==='undo'?state.future:state.history;if(!from.length)return;to.push(snapshot());const value=from.pop();for(const t of jobs.values())clearTimeout(t);jobs.clear();state.stages=value.stages;state.selected=value.selected;for(const s of state.stages){delete s.requestToken;const cached=state.cache[key(s)];s.status=cached!==undefined?'ready':s.text?'stale':'empty';s.seconds=cached??null;}render();}
function splitStage() {const s=selected(),parts=sentences(s.text);if(duration(s)===null||parts.length<2)return;remember();const index=state.stages.indexOf(s),ratio=1/parts.length,mid=s.start+sourceSeconds(s)*ratio;const first={...clone(s),id:'split-'+(++state.serial),text:parts[0],end:mid,status:'stale',seconds:null,fixtureSeconds:s.seconds*ratio};const second={...clone(s),id:'split-'+(++state.serial),text:parts.slice(1).join(''),start:mid,status:'stale',seconds:null,fixtureSeconds:s.seconds*(1-ratio)};state.stages.splice(index,1,first,second);state.selected=first.id;render();notify('已按示例句界拆分，两段配音待准备。');}
document.addEventListener('pointerdown',e=>{if(popup&&!e.target.closest('.popover')&&!popup.anchor.contains(e.target))closePopup();});
document.addEventListener('click',e=>{
  const option=e.target.closest('[data-option]');if(option&&popup?.type==='combo'){chooseOption(Number(option.dataset.option));return;}
  const comboButton=e.target.closest('[data-combo]');if(comboButton&&!comboButton.disabled){if(popup?.anchor===comboButton)closePopup(true);else openCombo(comboButton);return;}
  if(e.target.closest('.inline-editor'))return;const editableCell=e.target.closest('[data-edit]')||(!e.target.closest('button,.narration-meta')&&e.target.closest('.tag-cell,.narration-cell')?.querySelector('[data-edit]'));if(editableCell){beginEdit(editableCell.dataset.id,editableCell.dataset.edit);return;}
  const target=e.target.closest('[data-action]');if(!target||target.disabled)return;const action=target.dataset.action,id=target.dataset.id||state.selected;
  if(!['video-menu','scroll-left','scroll-right'].includes(action))closePopup();
  if(action==='select')selectVideo(id);
  else if(action==='video'){selectVideo(id,!!stageById(id).asset);if(!stageById(id).asset){document.querySelector('#video-file').dataset.id=id;document.querySelector('#video-file').click();}else document.querySelector('.video-cell[data-id="'+id+'"]').focus();}
  else if(action==='video-menu')openVideoMenu(target,id);
  else if(action==='copy')copyVideo(id);
  else if(action==='paste')pasteVideo(id);
  else if(action==='replace'){document.querySelector('#video-file').dataset.id=id;document.querySelector('#video-file').click();}
  else if(action==='sample')replaceAsset(id,assets.get(stageById(id).asset==='demo-b'?'demo-a':'demo-b'));
  else if(action==='edit-text')beginEdit(id,'text');
  else if(action==='prepare')prepare(id);
  else if(action==='prepare-all')state.stages.filter(s=>s.status!=='ready').forEach(s=>prepare(s.id));
  else if(action==='cancel-speech'){const s=stageById(id);clearTimeout(jobs.get(id));jobs.delete(id);s.requestToken=++state.serial;s.status='stale';s.seconds=null;refreshDerived();}
  else if(action==='toggle-tags'){state.showTags=!state.showTags;render();}
  else if(action==='style'){state.style=target.dataset.value;render();}
  else if(action==='undo'||action==='redo')restoreHistory(action);
  else if(action==='add'){commitEdit();remember();const newId='new-'+(++state.serial);state.stages.push({id:newId,label:'',text:'',asset:null,start:0,end:0,status:'empty',seconds:null,fixtureSeconds:4.8});state.selected=newId;render();document.querySelector('[data-stage-id="'+newId+'"]').scrollIntoView({block:'nearest',inline:'nearest'});}
  else if(action==='delete'){if(state.stages.length<2)return;remember();const i=state.stages.findIndex(s=>s.id===state.selected);clearTimeout(jobs.get(state.selected));jobs.delete(state.selected);state.stages.splice(i,1);state.selected=state.stages[Math.min(i,state.stages.length-1)].id;render();}
  else if(action==='split')splitStage();
  else if(action==='scroll-left'||action==='scroll-right'){const v=document.querySelector('.stage-viewport');v.scrollLeft+=(action==='scroll-left'?-1:1)*v.clientWidth*.8;}
  else if(action==='play'){const p=document.querySelector('#preview-video');if(p.paused){if(p.currentTime>=selected().end-.02)seekSelected();p.play().catch(()=>{});}else p.pause();}
  else if(action==='fullscreen')document.querySelector('.phone-screen').requestFullscreen?.().catch(()=>{});
  else if(action==='next')notify('设计预览：此处进入封面与发布设置。');
  else if(action==='audition')notify('配音状态模拟；当前预览不发起真实配音。');
  else if(action==='nav')notify('本轮仅复核阶段编辑预览。');
});
document.addEventListener('change',e=>{if(e.target.id==='video-file'){const file=e.target.files[0],id=e.target.dataset.id;e.target.value='';if(file)importFile(file,id);}});
document.addEventListener('input',e=>{if(e.target.classList.contains('scrub')){const s=selected(),p=document.querySelector('#preview-video');p.currentTime=s.start+Number(e.target.value)/1000*sourceSeconds(s);updateClock();}});
const textFocused = () => ['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)||document.activeElement?.isContentEditable;
const videoContext = () => !textFocused()&&!!document.activeElement?.closest('.timeline');
document.addEventListener('copy',e=>{if(!videoContext()||!selected().asset)return;e.preventDefault();const data=copyVideo();e.clipboardData?.setData('application/x-studio-video',data);e.clipboardData?.setData('text/plain','studio-preview-video:'+data);});
document.addEventListener('paste',e=>{if(!videoContext())return;const file=[...(e.clipboardData?.files||[])].find(f=>f.type.startsWith('video/'));if(file){e.preventDefault();importFile(file,state.selected);return;}const raw=e.clipboardData?.getData('application/x-studio-video')||e.clipboardData?.getData('text/plain')?.replace(/^studio-preview-video:/,'');try{const payload=JSON.parse(raw);if(validVideo(payload)){e.preventDefault();pasteVideo(state.selected,payload);}}catch{} });
document.addEventListener('keydown',e=>{
  if(popup?.type==='combo'){const p=popup,count=dropdowns[p.name].options.length;if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();p.index=e.key==='Home'?0:e.key==='End'?count-1:(p.index+(e.key==='ArrowDown'?1:-1)+count)%count;document.querySelectorAll('[data-option]')[p.index].focus();}else if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseOption(p.index);}else if(e.key==='Escape'){e.preventDefault();closePopup(true);}else if(e.key==='Tab')closePopup(true);return;}
  if(popup?.type==='video'){const items=[...document.querySelectorAll('.video-menu button:not(:disabled)')];if(e.key==='Escape'){e.preventDefault();closePopup(true);}else if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();items[(items.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();}else if(e.key==='Tab')closePopup(true);return;}
  if(textFocused())return;const target=e.target.closest('[data-combo]');if(target&&['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();openCombo(target,e.key);return;}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();restoreHistory(e.shiftKey?'redo':'undo');return;}
  if(e.target.matches('[data-edit]')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();beginEdit(e.target.dataset.id,e.target.dataset.edit);return;}
  if(e.target.matches('.video-cell')&&(e.key==='Enter'||e.key===' ')){e.preventDefault();e.target.click();}
});
window.addEventListener('resize',()=>{closePopup();syncArrows();});
window.addEventListener('beforeunload',()=>{for(const a of assets.values())if(a.url.startsWith('blob:'))URL.revokeObjectURL(a.url);});
window.__studioStage5Preview={getState:()=>clone({...state,starts:starts(),total:total(),speeds:state.stages.map(speed),pendingImport}),setScene:reset};
reset(new URLSearchParams(location.search).get('scene')||'overview');
