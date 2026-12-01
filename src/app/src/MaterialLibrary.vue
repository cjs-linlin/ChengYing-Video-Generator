<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch } from 'vue';
import { voiceLabel } from './voice-label.js';
import { ElMessageBox } from 'element-plus';
import { Plus, VideoPlay, Microphone, Headset } from '@element-plus/icons-vue';
const props = defineProps({ voices: { type: Array, default: () => [] }, fonts: { type: Array, default: () => [] }, projectMusic: { type: Array, default: () => [] }, externalError: { type: String, default: '' }, coverTitle: { type: String, default: '' }, hasCoverVideo: { type: Boolean, default: false } });
const emit = defineEmits(['changed', 'use']);
const tabs = [{id:'voice',label:'配音'}, {id:'subtitle',label:'字幕'}, {id:'music',label:'背景音乐'}, {id:'cover',label:'封面'}, {id:'images',label:'图片素材'}];
const type = ref('voice'), data = ref({ configs: [], images: [], fonts: [], warnings: [] }), loading = ref(false), saving = ref(false), notice = ref(''), error = ref('');
const editing = ref(false), editId = ref(null), name = ref(''), draft = reactive({}), imageFilter = ref('all'), coverTab = ref('title'), musicPreview = ref(''), voicePreview = ref(''), previewBusy = ref(false), selectedMusic = ref(false);
const coverPreviewPlatform = ref('xiaohongshu'), renderedCover = ref(''), coverRenderBusy = ref(false), coverRenderError = ref('');
let coverRevision = 0, coverTimer = null, coverRenderRunning = false, coverUnmounted = false;
function queueCoverPreview() {
  coverRevision++; renderedCover.value = ''; coverRenderError.value = '';
  clearTimeout(coverTimer);
  if (!editing.value || type.value !== 'cover' || !props.hasCoverVideo) { coverRenderBusy.value = false; return; }
  coverRenderBusy.value = true;
  coverTimer = setTimeout(renderCoverPreview, 400);
}
async function renderCoverPreview() {
  if (coverRenderRunning || coverUnmounted || !editing.value || type.value !== 'cover' || !props.hasCoverVideo) return;
  coverRenderRunning = true;
  const revision = coverRevision;
  const settings = JSON.parse(JSON.stringify(draft));
  if (settings.maskMode !== 'custom') settings.maskImageId = null;
  settings.ipImageId ||= null;
  if (settings.titleFont !== 'custom') settings.customFontId = null;
  try {
    const response = await window.studio.libraryCoverPreview({ settings, title:props.coverTitle, platform:coverPreviewPlatform.value });
    if (revision === coverRevision && !coverUnmounted) {
      if (response.error) coverRenderError.value = response.error;
      else renderedCover.value = response.url;
    }
  } catch (e) { if (revision === coverRevision && !coverUnmounted) coverRenderError.value = `封面预览失败：${e.message}`; }
  finally {
    coverRenderRunning = false;
    if (coverUnmounted) return;
    if (revision !== coverRevision && editing.value && type.value === 'cover' && props.hasCoverVideo) { clearTimeout(coverTimer); coverTimer = setTimeout(renderCoverPreview, 50); }
    else coverRenderBusy.value = false;
  }
}
watch(() => [editing.value, type.value, JSON.stringify(draft), props.coverTitle, props.hasCoverVideo, coverPreviewPlatform.value], queueCoverPreview);
onUnmounted(() => { coverUnmounted = true; clearTimeout(coverTimer); });
const current = computed(() => data.value.configs.filter(x => x.type === type.value));
const images = computed(() => data.value.images.filter(x => imageFilter.value === 'all' || x.category === imageFilter.value));
const backgroundImages = computed(() => data.value.images.filter(x => x.category === 'background'));
const ipImages = computed(() => data.value.images.filter(x => x.category === 'ip'));
const types = { voice:'配音配置', subtitle:'字幕样式', music:'背景音乐', cover:'封面样式' };
function cardSummary(item) {
  if (item.missingAssets?.length) return `缺少：${item.missingAssets.join('、')}`;
  const s = item.settings;
  if (item.type === 'voice') return `${voiceLabel(props.voices.find(v => v.id === s.voice) || s.voice)} · ${s.rate} 倍`;
  if (item.type === 'subtitle') return `${s.enabled ? '字幕开启' : '字幕关闭'} · ${s.size} 号 · ${s.color === 'yellow' ? '黄色' : '白色'}`;
  if (item.type === 'music') return s.enabled ? `${s.sourcePath?.split(/[\\/]/).pop() || '音乐'} · ${s.speed} 倍` : '不使用背景音乐';
  return `标题${({top:'上方',middle:'居中',bottom:'下方'})[s.titlePosition]} · ${s.maskMode === 'custom' ? '图片蒙版' : '纯白蒙版'}`;
}
function cardStyle(item) {
  if (item.type === 'subtitle') return { color:item.settings.color === 'yellow' ? '#f2d365' : '#fff', fontFamily:item.settings.font };
  if (item.type === 'cover') return { color:item.settings.titleColor, fontWeight:item.settings.titleWeight, background:'#d8d8cf' };
  return {};
}
const sampleTitleStyle = computed(() => {
  const color = /^#[0-9a-f]{6}$/i.test(draft.titleColor || '') ? draft.titleColor : '#161616';
  const rgb = [1,3,5].map(i => parseInt(color.slice(i, i + 2), 16));
  const light = '#' + rgb.map(c => Math.round(c * .45 + 255 * .55).toString(16).padStart(2, '0')).join('');
  const shadow = { plain:'none', shadow:'2px 2px 2px #0009', stereo:'3px 3px #1e2326', double:'-2px 0 #00b7ca, 2px 0 #ef4a6a', gradient:'none' };
  return { top:({top:'20%',middle:'50%',bottom:'70%'})[draft.titlePosition], textAlign:draft.titleAlign, color, fontFamily:draft.titleFont === 'custom' ? 'LibraryPreviewFont' : draft.titleFont, fontSize:(draft.titleSize / 1080 * 100)+'cqw', fontWeight:draft.titleWeight, WebkitTextStroke:draft.titleOutline ? `0.4px ${rgb.reduce((a,b)=>a+b,0)<384?'#fff':'#000'}` : '0', textShadow:shadow[draft.titleEffect], backgroundImage:draft.titleEffect === 'gradient' ? `linear-gradient(90deg,${color},${light})` : 'none', WebkitBackgroundClip:draft.titleEffect === 'gradient' ? 'text' : 'border-box', WebkitTextFillColor:draft.titleEffect === 'gradient' ? 'transparent' : color };
});
let previewFace = null;
watch(() => [draft.titleFont, draft.customFontId], async ([font, id]) => {
  if (font !== 'custom' || !id) return;
  const result = await window.studio.libraryPreviewFont(id);
  if (result.error) { error.value = result.error; return; }
  try { const face = new FontFace('LibraryPreviewFont', new Uint8Array(result.bytes)); await face.load(); if (previewFace) document.fonts.delete(previewFace); document.fonts.add(face); previewFace = face; }
  catch { error.value = '字体预览失败，请重新导入字体。'; }
});
const defaults = {
  voice: { voice:'zh-CN-XiaoxiaoNeural', rate:1 },
  subtitle: { enabled:true, font:'Microsoft YaHei', size:14, color:'white', position:'bottom', maskEnabled:true, maskMode:'color', maskColor:'#000000', maskOpacity:50, maskImageId:null },
  music: { enabled:false, sourcePath:null, volume:.1, speed:1 },
  cover: { maskMode:'white', maskOpacity:50, maskImageId:null, ipImageId:null, logoPosition:'right', logoSize:22, titlePosition:'middle', titleAlign:'center', titleColor:'#161616', titleFont:'Microsoft YaHei', customFontId:null, titleSize:84, titleWeight:'normal', titleOutline:true, titleEffect:'plain' }
};
async function refresh() {
  loading.value = true;
  try { const result = await window.studio.libraryList(); if (result.error) throw new Error(result.error); data.value = result; }
  catch (e) { error.value = e.message; }
  finally { loading.value = false; }
}
onMounted(refresh);
function switchType(id) { type.value = id; editing.value = false; error.value = ''; notice.value = ''; }
function edit(item) {
  editId.value = item?.id || null; name.value = item?.name || ''; coverTab.value = 'title';
  Object.keys(draft).forEach(k => delete draft[k]); Object.assign(draft, JSON.parse(JSON.stringify(item?.settings || defaults[type.value])));
  selectedMusic.value = false; musicPreview.value = item?.previewUrl || ''; voicePreview.value = ''; error.value = ''; notice.value = ''; editing.value = true;
}
async function save(asNew = false) {
  if (!name.value.trim()) { error.value = '请输入配置名称。'; return; }
  if (asNew && editId.value) {
    try { const result = await ElMessageBox.prompt('请输入新配置的名称。', '另存为新配置', { inputValue: `${name.value} 副本`, confirmButtonText:'另存', cancelButtonText:'取消', inputValidator: value => !!value?.trim() || '请输入名称' }); name.value = result.value.trim(); }
    catch { return; }
  }
  saving.value = true; error.value = '';
  try {
    const settings = { ...draft }; if (type.value === 'music' && selectedMusic.value) settings.sourcePath = 'selected';
    if (type.value === 'cover') { if (settings.maskMode !== 'custom') settings.maskImageId = null; settings.ipImageId ||= null; if (settings.titleFont !== 'custom') settings.customFontId = null; }
    if (type.value === 'subtitle' && settings.maskMode !== 'image') settings.maskImageId = null;
    const result = await window.studio.librarySaveConfig({ id: asNew ? undefined : editId.value || undefined, type: type.value, name: name.value, settings });
    if (result.error) throw new Error(result.error);
    await refresh(); emit('changed', result.id); notice.value = `“${result.name}”已保存。`; editing.value = false;
  } catch (e) { error.value = e.message; }
  finally { saving.value = false; }
}
async function remove(item) {
  try { await ElMessageBox.confirm(`删除“${item.name}”？已生成任务的快照不受影响。`, '删除配置', { type:'warning', confirmButtonText:'删除', cancelButtonText:'取消' }); }
  catch { return; }
  const result = await window.studio.libraryDeleteConfig(item.id); if (result.error) error.value = result.error; else { await refresh(); emit('changed'); notice.value = '配置已删除。'; }
}
async function importImage(category) {
  error.value = ''; const result = await window.studio.libraryImportImage(category);
  if (result.error) error.value = result.error; else if (!result.cancelled) { await refresh(); emit('changed'); notice.value = '图片已上传。'; }
  return result;
}
async function uploadFor(category) { const result = await importImage(category); if (result?.id) { if (category === 'ip') draft.ipImageId = result.id; else { draft.maskMode = type.value === 'subtitle' ? 'image' : 'custom'; draft.maskImageId = result.id; } } }
async function renameImage(item) {
  try { const result = await ElMessageBox.prompt('输入新的图片名称。', '重命名', { inputValue:item.name, confirmButtonText:'保存', cancelButtonText:'取消', inputValidator:value=>!!value?.trim() || '请输入名称' }); const saved = await window.studio.libraryRenameImage(item.id, result.value); if (saved.error) error.value = saved.error; else { await refresh(); emit('changed'); } } catch {}
}
async function removeImage(item) {
  try { await ElMessageBox.confirm(`删除“${item.name}”？引用中的图片不能删除，原始上传文件不受影响。`, '删除图片', {type:'warning',confirmButtonText:'删除',cancelButtonText:'取消'}); } catch { return; }
  const result = await window.studio.libraryDeleteImage(item.id); if (result.error) error.value = result.error; else { await refresh(); emit('changed'); notice.value = '图片已删除。'; }
}
async function importFont() { const result = await window.studio.libraryImportFont(); if (result.error) error.value = result.error; else if (!result.cancelled) { await refresh(); draft.titleFont = 'custom'; draft.customFontId = result.id; } }
async function pickMusic() { const result = await window.studio.librarySelectMusic(); if (result.error) error.value = result.error; else if (!result.cancelled) { selectedMusic.value = true; draft.enabled = true; draft.sourcePath = 'selected'; musicPreview.value = result.url; } }
async function pickProjectMusic(track) { const result = await window.studio.librarySelectProjectMusic(track); if (result.error) { error.value = result.error; return; } selectedMusic.value = true; draft.enabled = true; draft.sourcePath = 'selected'; musicPreview.value = result.url; }
async function previewVoice() { previewBusy.value = true; error.value = ''; try { const result = await window.studio.previewVoice(draft.voice, draft.rate); if (result.error) error.value = result.error; else voicePreview.value = result.url; } finally { previewBusy.value = false; } }
</script>
<template>
  <div class="library">
    <div class="library-heading"><div><p class="kicker">YOUR CREATIVE LIBRARY</p><h1>{{ editing ? `编辑${types[type]}` : '把喜欢的，留在这里' }}</h1><p>{{ editing ? (type === 'cover' ? '配置单独保存；已生成的封面可在编辑页应用并保存。' : '配置单独保存，可在创建视频时选择。') : '管理配音、字幕、音乐、封面和图片素材。' }}</p></div><el-button v-if="editing" @click="editing = false">返回素材库</el-button><el-button v-else-if="type!=='images'" class="new-action" @click="edit()"><el-icon><Plus /></el-icon>新建{{ types[type] }}</el-button><div v-else><el-button @click="importImage('background')">上传背景图</el-button><el-button class="new-action" @click="importImage('ip')">上传 IP 图片</el-button></div></div>
    <el-alert v-if="error" :title="error" type="error" :closable="true" @close="error = ''"/>
    <el-alert v-if="props.externalError" :title="props.externalError" type="error" :closable="false"/>
    <el-alert v-if="notice" :title="notice" type="success" :closable="true" @close="notice = ''"/>
    <el-alert v-for="warning in data.warnings" :key="warning" :title="warning" type="warning" :closable="false"/>
    <template v-if="!editing">
      <nav class="library-tabs" aria-label="素材分类"><button v-for="tab in tabs" :key="tab.id" :class="{ active: type===tab.id }" @click="switchType(tab.id)">{{ tab.label }}</button></nav>
      <div class="library-row"><div><h2>{{ tabs.find(x=>x.id===type)?.label }}</h2><p class="helper">{{ type==='images' ? '图片复制保存在本机；可按用途筛选。' : '每项配置独立保存，可随时修改或另存。' }}</p></div></div>
      <div v-if="type==='images'" class="image-filters"><button v-for="f in [{id:'all',label:'全部'},{id:'background',label:'背景图'},{id:'ip',label:'IP 图片'}]" :key="f.id" :class="{active:imageFilter===f.id}" @click="imageFilter=f.id">{{ f.label }}</button></div>
      <div v-if="loading" class="empty-state">正在读取素材库…</div>
      <template v-else-if="type!=='images'"><div v-if="!current.length" class="empty-state">还没有{{ types[type] }}。点击右上角新建。</div><div v-else class="library-grid"><article v-for="item in current" :key="item.id" class="library-card"><div class="card-preview" :style="cardStyle(item)"><el-icon v-if="type==='voice'" aria-hidden="true"><Microphone /></el-icon><el-icon v-else-if="type==='music'" aria-hidden="true"><Headset /></el-icon><span>{{ type==='voice' ? '配音' : type==='subtitle' ? '这里是字幕预览' : type==='music' ? '背景音乐' : '封面标题' }}</span></div><div class="card-body"><strong class="item-name" :title="item.name">{{ item.name }}</strong><p class="helper">{{ cardSummary(item) }}</p><div class="card-actions"><el-button link type="primary" @click="emit('use', item)">选用</el-button><el-button link @click="edit(item)">编辑</el-button><el-button link type="danger" @click="remove(item)">删除</el-button></div></div></article></div></template>
      <template v-else><div v-if="!images.length" class="empty-state">暂无图片，上传背景图或个人 IP 图片后会显示在这里。</div><div v-else class="library-grid image-grid"><article v-for="item in images" :key="item.id" class="library-card"><el-image v-if="!item.missing" class="image-thumb" :src="item.url" :preview-src-list="[item.url]" preview-teleported fit="cover"/><div v-else class="image-thumb missing">图片文件缺失</div><div class="card-body"><strong class="item-name" :title="item.name">{{ item.name }}</strong><p class="helper">{{ item.category==='ip' ? 'IP 图片' : '背景图' }}</p><div class="card-actions"><el-button link @click="renameImage(item)">重命名</el-button><el-button link type="danger" @click="removeImage(item)">删除</el-button></div></div></article></div></template>
    </template>
    <template v-else>
      <section class="editor has-preview"><div class="editor-fields"><label>配置名称</label><el-input v-model="name" maxlength="60" show-word-limit placeholder="例如：日常讲解"/>
        <div v-if="type==='voice'" class="form-grid"><div><label>配音音色</label><el-select v-model="draft.voice" filterable><el-option v-for="v in props.voices" :key="v.id" :label="voiceLabel(v)" :value="v.id"/></el-select></div><div><label>语速 · {{ Number(draft.rate).toFixed(2) }} 倍</label><el-slider v-model="draft.rate" :min=".75" :max="1.5" :step=".05"/></div></div>
        <div v-if="type==='subtitle'" class="form-grid"><div><label>启用字幕</label><el-switch v-model="draft.enabled"/></div><div><label>字体</label><el-select v-model="draft.font"><el-option label="微软雅黑" value="Microsoft YaHei"/><el-option label="黑体" value="SimHei"/><el-option label="宋体" value="SimSun"/></el-select></div><div><label>字号</label><el-select v-model="draft.size"><el-option v-for="size in [12,14,17,20,24,28,32]" :key="size" :label="String(size)" :value="size"/></el-select></div><div><label>颜色</label><el-select v-model="draft.color"><el-option label="白色" value="white"/><el-option label="黄色" value="yellow"/></el-select></div><div><label>底部位置</label><el-select v-model="draft.position"><el-option label="更低" value="low"/><el-option label="标准" value="bottom"/><el-option label="稍高" value="raised"/><el-option label="更高" value="higher"/></el-select></div><div><label>字幕蒙版</label><el-switch v-model="draft.maskEnabled"/></div><template v-if="draft.maskEnabled"><div><label>蒙版类型</label><el-select v-model="draft.maskMode"><el-option label="纯色" value="color"/><el-option label="背景图片" value="image"/></el-select></div><div v-if="draft.maskMode==='color'"><label>蒙版颜色</label><el-color-picker v-model="draft.maskColor" color-format="hex" @change="draft.maskColor = $event || '#000000'"/></div><div v-else><label>蒙版背景图片</label><el-select v-model="draft.maskImageId" placeholder="选择背景图"><el-option v-for="img in backgroundImages" :key="img.id" :label="img.name" :value="img.id" :disabled="img.missing"/></el-select><el-button class="inline-action" @click="uploadFor('background')">上传背景图</el-button></div><div><label>不透明度 · {{ draft.maskOpacity }}%</label><el-slider v-model="draft.maskOpacity" :min="0" :max="100"/></div><p class="helper">蒙版为字幕位置的全宽横带，在视频全程显示；图片居中填满并裁切，图片自身透明度与所选不透明度相乘。</p></template></div>
        <div v-if="type==='music'" class="form-grid"><div><label>使用背景音乐</label><el-switch v-model="draft.enabled"/></div><div><label>音乐文件</label><el-button @click="pickMusic">{{ draft.sourcePath ? '更换音乐' : '选择本地音乐' }}</el-button><el-select v-if="props.projectMusic.length" placeholder="选择项目音乐" class="inline-action" @change="pickProjectMusic"><el-option v-for="track in props.projectMusic" :key="track" :label="track" :value="track"/></el-select><p class="helper filename" :title="draft.sourcePath || '尚未选择音乐'">{{ selectedMusic ? '已选择新音乐' : draft.sourcePath ? draft.sourcePath.split(/[\\/]/).pop() : '尚未选择音乐' }}</p></div><div><label>音量 · {{ Math.round(draft.volume*100) }}%</label><el-slider v-model="draft.volume" :min="0" :max=".5" :step=".01"/></div><div><label>速度 · {{ Number(draft.speed).toFixed(2) }} 倍</label><el-slider v-model="draft.speed" :min=".5" :max="4" :step=".05"/></div><p class="helper">音乐授权需自行确认；音乐不足时循环，速度不影响配音。</p></div>
        <template v-if="type==='cover'"><div class="editor-tabs"><button :class="{active:coverTab==='title'}" @click="coverTab='title'">标题</button><button :class="{active:coverTab==='mask'}" @click="coverTab='mask'">蒙版与 IP</button></div><div v-if="coverTab==='title'" class="form-grid"><div><label>上下位置</label><el-select v-model="draft.titlePosition"><el-option label="上方" value="top"/><el-option label="中间" value="middle"/><el-option label="下方" value="bottom"/></el-select></div><div><label>水平位置</label><el-select v-model="draft.titleAlign"><el-option label="靠左" value="left"/><el-option label="居中" value="center"/><el-option label="靠右" value="right"/></el-select></div><div><label>字体</label><el-select v-model="draft.titleFont" filterable><el-option v-for="font in props.fonts" :key="font.id" :label="font.name" :value="font.id"/><el-option label="自定义字体" value="custom"/></el-select><el-button class="inline-action" @click="importFont">导入字体</el-button></div><div v-if="draft.titleFont==='custom'"><label>已导入字体</label><el-select v-model="draft.customFontId"><el-option v-for="font in data.fonts" :key="font.id" :label="font.name + (font.missing ? '（缺失）' : '')" :value="font.id" :disabled="font.missing"/></el-select></div><div><label>字号 · {{ draft.titleSize }}</label><el-slider v-model="draft.titleSize" :min="48" :max="240" :step="2"/></div><div><label>颜色</label><el-color-picker v-model="draft.titleColor" color-format="hex"/><el-button class="inline-action" @click="draft.titleColor='#ffffff'; draft.titleWeight='bold'; draft.titleOutline=true">设为白色粗字</el-button></div><div><label>字重</label><el-select v-model="draft.titleWeight"><el-option label="常规" value="normal"/><el-option label="加粗" value="bold"/></el-select></div><div><label>描边</label><el-switch v-model="draft.titleOutline"/></div><div><label>艺术字效果</label><el-select v-model="draft.titleEffect"><el-option label="无" value="plain"/><el-option label="投影" value="shadow"/><el-option label="立体叠影" value="stereo"/><el-option label="双色叠影" value="double"/><el-option label="渐变" value="gradient"/></el-select></div></div><div v-else class="form-grid"><div><label>蒙版</label><el-select v-model="draft.maskMode"><el-option label="纯白" value="white"/><el-option label="背景图片" value="custom"/></el-select></div><div v-if="draft.maskMode==='custom'"><label>背景图片</label><el-select v-model="draft.maskImageId" placeholder="先在图片素材中上传"><el-option v-for="img in backgroundImages" :key="img.id" :label="img.name" :value="img.id" :disabled="img.missing"/></el-select><el-button class="inline-action" @click="uploadFor('background')">上传背景图</el-button></div><div><label>蒙版不透明度 · {{ draft.maskOpacity }}%</label><el-slider v-model="draft.maskOpacity" :min="0" :max="100"/></div><div><label>个人 IP 图片</label><el-select v-model="draft.ipImageId" clearable placeholder="不使用"><el-option v-for="img in ipImages" :key="img.id" :label="img.name" :value="img.id" :disabled="img.missing"/></el-select><el-button class="inline-action" @click="uploadFor('ip')">上传 IP 图片</el-button></div><div><label>IP 位置</label><el-select v-model="draft.logoPosition"><el-option label="底部左侧" value="left"/><el-option label="底部居中" value="center"/><el-option label="底部右侧" value="right"/></el-select></div><div><label>IP 大小 · {{ draft.logoSize }}%</label><el-slider v-model="draft.logoSize" :min="5" :max="50"/></div></div></template>
        </div><div class="live-sample"><div class="live-heading"><small>PREVIEW</small><strong>{{ type==='voice' ? '试听配音' : type==='music' ? '试听音乐' : type==='subtitle' ? '字幕预览' : '封面预览' }}</strong><p>{{ type==='voice' ? '试听使用固定示例文字' : type==='music' ? '试听使用所选音乐和速度' : '配置改变时预览同步更新' }}</p></div><div v-if="type==='voice' || type==='music'" class="sound-preview"><el-button v-if="type==='voice'" round @click="previewVoice" :loading="previewBusy"><el-icon><VideoPlay /></el-icon>试听音色</el-button><audio v-if="type==='voice' && voicePreview" :src="voicePreview" controls autoplay/><audio v-if="type==='music' && musicPreview" :src="musicPreview" controls :playbackRate="draft.speed"/><span v-if="type==='music' && !musicPreview">选择音乐后可试听</span></div><template v-else-if="type==='cover' && props.hasCoverVideo"><div class="preview-platform"><button v-for="option in [{id:'xiaohongshu',name:'小红书 3:4'},{id:'douyin',name:'抖音 9:16'},{id:'shipinhao',name:'视频号 9:16'}]" :key="option.id" :class="{active:coverPreviewPlatform===option.id}" @click="coverPreviewPlatform=option.id">{{ option.name }}</button></div><div class="live-phone" :style="{aspectRatio:coverPreviewPlatform==='xiaohongshu'?'3 / 4':'9 / 16'}"><img v-if="renderedCover" class="rendered-cover" :src="renderedCover" alt="按当前配置生成的封面预览"/><div v-else class="render-status" role="status">{{ coverRenderBusy ? '正在生成真实封面预览…' : coverRenderError || '预览不可用' }}</div></div></template><div v-else class="live-phone"><img v-if="type==='cover' && draft.maskMode==='custom' && draft.maskImageId" class="sample-mask" :src="data.images.find(x=>x.id===draft.maskImageId)?.url" :style="{opacity:draft.maskOpacity/100}" alt=""/><div v-else-if="type==='cover'" class="sample-mask" :style="{background:'#fff',opacity:draft.maskOpacity/100}"></div><div v-if="type==='cover'" class="sample-title" :style="sampleTitleStyle">{{ props.coverTitle || '封面标题预览' }}</div><img v-if="type==='cover' && draft.ipImageId" class="sample-ip" :src="data.images.find(x=>x.id===draft.ipImageId)?.url" :style="{width:draft.logoSize+'%',left:draft.logoPosition==='left'?'5%':draft.logoPosition==='center'?'50%':'auto',right:draft.logoPosition==='right'?'5%':'auto',transform:draft.logoPosition==='center'?'translateX(-50%)':'none'}" alt=""/><div v-if="type==='subtitle' && draft.enabled && draft.maskEnabled" class="sample-band" :style="{height:((draft.size*2.2+8)/384*100)+'%',bottom:(({low:12,bottom:25,raised:45,higher:65})[draft.position]/384*100)+'%',opacity:draft.maskOpacity/100,backgroundColor:draft.maskMode==='color'?draft.maskColor:'transparent',backgroundImage:draft.maskMode==='image' && draft.maskImageId ? `url('${data.images.find(x=>x.id===draft.maskImageId)?.url || ''}')` : 'none'}"></div><span v-if="type==='subtitle' && draft.enabled" class="sample-subtitle" :style="{color:draft.color==='yellow'?'#ffff00':'#fff',fontFamily:draft.font,fontSize:Math.max(10,draft.size*.8)+'px',bottom:(({low:12,bottom:25,raised:45,higher:65})[draft.position]/384*100)+'%' }">这里是字幕预览</span></div><p class="helper">{{ type==='cover' ? (props.hasCoverVideo ? '预览使用原视频首帧与实际封面渲染；封面选帧或平台不同会影响画面。' : '未选择原视频，当前为样式示意；选择视频后显示真实封面预览。') : type==='subtitle' ? '实际字幕以视频合成为准。' : type==='music' ? '授权需自行确认。' : '配音服务需要网络连接。' }}</p></div>
        <div class="editor-actions"><el-button @click="editing=false">取消</el-button><el-button v-if="editId" @click="save(true)" :loading="saving">另存为新配置</el-button><el-button type="primary" @click="save(false)" :loading="saving">保存配置</el-button></div>
      </section>
    </template>
  </div>
</template>
<style scoped>
.new-action{background:#252625;color:#fff;border:0;border-radius:22px;padding:0 22px;height:44px}.new-action:hover{background:#3b3c38;color:#fff}.library-heading,.library-row{display:flex;justify-content:space-between;align-items:center;gap:20px}.library-heading{margin-bottom:28px}.library-heading h1{margin:4px 0;font-size:24px}.library-heading p{margin:0;color:#837c70;font-size:13px}.library-heading .kicker{font-size:10px;letter-spacing:.14em}.library-tabs,.image-filters,.editor-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0 25px}.library-tabs button,.image-filters button,.editor-tabs button{border:0;background:transparent;border-radius:20px;padding:9px 17px;color:#625e56;cursor:pointer}.library-tabs .active,.image-filters .active,.editor-tabs .active{background:#242724;color:white}.library-row h2{font-size:17px;margin:0}.library-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(205px,1fr));gap:14px}.library-card{background:#faf9f5;border-radius:12px;padding:10px;min-width:0}.card-preview{height:100px;background:#292d2a;border-radius:8px;color:#f4ede0;display:grid;place-items:center;font-size:14px}.card-body{padding:12px 4px 4px;overflow-wrap:anywhere}.card-actions{display:flex;gap:12px}.card-actions .el-button+.el-button{margin-left:0}.image-thumb{width:100%;height:140px;border-radius:8px;background:#e6e3da;display:grid;place-items:center}.missing{font-size:12px;color:#8b5a4a}.empty-state{background:#efede6;border-radius:12px;padding:45px 20px;text-align:center;color:#817b70;font-size:13px}.editor{max-width:1140px;padding:0}.editor.has-preview{display:grid;grid-template-columns:minmax(0,1.45fr) minmax(200px,1fr);gap:20px;align-items:stretch;background:transparent}.editor-fields{background:#faf9f5;border-radius:22px;padding:24px}.has-preview>.live-sample{grid-column:2;grid-row:1}.has-preview>.editor-actions{grid-column:1 / -1;margin-top:0}.editor>label{margin-top:0}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;margin-top:22px}.editor-tabs{margin:24px 0 8px;background:#eeece5;padding:4px}.editor-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;margin-top:32px}.inline-action{margin-top:10px}.live-sample{margin-top:0;display:flex;flex-direction:column;align-items:center;gap:12px;background:#242524;padding:28px;border-radius:22px;min-height:450px;justify-content:center}.live-sample .helper{color:#b7b6a9}.live-heading{align-self:stretch;color:#f3f1e9}.live-heading small,.live-heading strong{display:block}.live-heading small{color:#aaa99e;letter-spacing:.12em;font-size:10px}.live-heading strong{margin-top:8px;font-size:16px}.live-heading p{font-size:11px;color:#aaa99e}.sound-preview{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#343835;border-radius:14px;width:100%;min-height:230px;padding:15px;color:#bcbdb3;font-size:12px}.sound-preview audio{width:100%}.rendered-cover{display:block;width:100%;height:100%;object-fit:contain}.render-status{height:100%;display:grid;place-items:center;padding:12px;text-align:center;color:#c7c7bd;font-size:12px;overflow-wrap:anywhere}.preview-platform{display:flex;justify-content:center;gap:4px;flex-wrap:wrap}.preview-platform button{border:0;border-radius:12px;padding:5px 8px;background:#3a3b37;color:#ccc;font-size:11px;cursor:pointer}.preview-platform button.active{background:#d18a68;color:white}.live-phone{container-type:inline-size;position:relative;overflow:hidden;width:min(100%,190px);aspect-ratio:9/16;border-radius:10px;background:#343936}.sample-mask{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.sample-title{position:absolute;left:8%;right:8%;transform:translateY(-50%);overflow-wrap:anywhere;line-height:1.3}.sample-ip{position:absolute;bottom:4%;height:35%;object-fit:contain}.sample-band{position:absolute;left:0;right:0;background-size:cover;background-position:center}.sample-subtitle{position:absolute;left:5%;right:5%;text-align:center;padding:3px;text-shadow:1px 1px #000}audio{display:block;max-width:100%;height:36px;margin-top:10px}@media(max-width:760px){.editor.has-preview{grid-template-columns:1fr}.has-preview>.live-sample{grid-column:1;grid-row:auto}.has-preview>.editor-actions{grid-column:1}.library-heading,.library-row{align-items:flex-start;flex-direction:column}.form-grid{grid-template-columns:1fr}}
</style>

<style scoped>
.library-heading{margin-bottom:14px}.library-heading h1{font-size:22px;margin:3px 0}.library-tabs{margin:7px 0 13px}.image-filters{margin:5px 0 12px}.library-tabs button,.image-filters button,.editor-tabs button{padding:7px 14px}.library-row{gap:12px}.library-row .helper{margin:5px 0 10px}.library-grid{gap:10px;grid-template-columns:repeat(auto-fill,minmax(190px,1fr))}.library-card{padding:8px;border-radius:12px}.card-preview{height:72px}.image-thumb{height:105px}.card-body{padding:8px 3px 2px}.card-body .helper{margin:4px 0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.item-name,.filename{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.empty-state{padding:24px 18px}.new-action{height:36px}.editor.has-preview{gap:14px}.editor-fields{border-radius:16px;padding:16px}.editor-fields label{margin-bottom:5px}.form-grid{gap:11px 16px;margin-top:12px}.form-grid .helper{margin:4px 0;font-size:11px;line-height:1.45}.editor-tabs{margin:12px 0 5px;padding:3px}.editor-actions{gap:8px}.editor-actions .el-button+.el-button{margin-left:0}.inline-action{margin-top:4px}.live-sample{padding:16px;gap:8px;min-height:310px;border-radius:16px}.live-heading strong{margin-top:4px}.live-heading p{margin:4px 0}.sound-preview{min-height:150px}.live-phone{width:min(100%,145px);max-height:260px}.live-sample .helper{margin:0;font-size:11px}.form-grid :deep(.el-slider){height:32px}.form-grid :deep(.el-button){min-height:30px}
@media(max-height:850px){.live-sample{min-height:270px}.live-phone{width:min(100%,120px);max-height:215px}.sound-preview{min-height:120px}.editor-fields{padding:12px 16px}.form-grid{gap:8px 14px}.library-heading{margin-bottom:10px}}
@media(max-width:760px){.library-heading,.library-row{gap:8px}.library-grid{grid-template-columns:repeat(auto-fill,minmax(160px,1fr))}}
</style>
<style scoped>
.card-preview{display:flex;align-items:center;justify-content:center;gap:8px}.card-preview .el-icon{font-size:20px}.el-button .el-icon{font-size:16px;margin-right:5px}
</style>
