<script setup>
import { VOICE_SPEEDS, MUSIC_SPEEDS } from './audio-options.mjs';
import { ref } from 'vue';
import { voiceLabel, siliconModels, siliconVoices } from './voice-label.js';
import ConfigRow from './library/ConfigRow.vue';
import HomeIconButton from './home/HomeIconButton.vue';
import { coverMaskOptions, isImageCoverMask } from './cover-mask.mjs';
const props = defineProps({ model: {type:Object,required:true}, type:String, voices:Array, connections:{type:Array,default:()=>[]}, fonts:Array, importedFonts:Array, backgroundImages:Array, ipImages:Array, projectMusic:Array, selectedMusic:Boolean, disabled:Boolean });
const emit = defineEmits(['import-font','upload','pick-music','pick-project-music','manage-connections']);
const coverTab = ref('title');
const importFont = () => emit('import-font');
const uploadFor = category => emit('upload', category);
const pickMusic = () => emit('pick-music');
const pickProjectMusic = track => emit('pick-project-music', track);
function changeProvider(provider){
  if(provider==='edge'){delete props.model.provider;delete props.model.connectionId;delete props.model.connectionRevision;delete props.model.model;props.model.voice='zh-CN-XiaoxiaoNeural';}
  else{props.model.provider='connection';props.model.pitch=0;props.model.model=siliconModels[0].id;props.model.voice='alex';changeConnection(props.connections.find(item=>item.implemented&&item.hasKey)?.id||'');}
}
function changeConnection(id){props.model.connectionId=id;props.model.connectionRevision=props.connections.find(item=>item.id===id)?.revision||1;}
function changeModel(model){props.model.model=model;props.model.voice='alex';}
</script>
<template>
  <el-form :disabled="props.disabled" class="config-fields" @submit.prevent>
    <div v-if="type==='voice'" class="form-grid voice-fields">
      <ConfigRow label="配音引擎" target="tts-engine" help="Edge TTS需联网；SiliconFlow按账户规则计费。"><el-select :teleported="true" popper-class="library-floating" id="tts-engine" :model-value="props.model.provider || 'edge'" @change="changeProvider"><el-option label="Edge TTS（默认）" value="edge"/><el-option label="SiliconFlow" value="connection"/></el-select></ConfigRow>
      <ConfigRow label="服务连接" target="tts-connection" help="密钥只存本机，不写入模板和任务。"><el-select :teleported="true" popper-class="library-floating" id="tts-connection" :model-value="props.model.connectionId" :disabled="props.model.provider!=='connection'" :placeholder="props.model.provider==='connection' ? '选择服务连接' : 'Edge TTS'" @change="changeConnection"><el-option v-for="item in props.connections" :key="item.id" :label="item.name+(!item.implemented?'（旧连接）':!item.hasKey?'（未配密钥）':'')" :value="item.id" :disabled="!item.implemented || !item.hasKey"/></el-select><HomeIconButton icon="settings" label="管理服务连接" :disabled="props.disabled" @click="emit('manage-connections')"/></ConfigRow>
      <ConfigRow v-if="props.model.provider==='connection'" label="模型" target="tts-model" help="模型是否可用以当前账户为准。"><el-select :teleported="true" popper-class="library-floating" id="tts-model" :model-value="props.model.model || siliconModels[0].id" filterable allow-create default-first-option @change="changeModel"><el-option v-for="item in siliconModels" :key="item.id" :label="item.name" :value="item.id"/></el-select></ConfigRow>
      <ConfigRow label="配音音色" target="tts-voice-id"><el-select :teleported="true" v-if="props.model.provider==='connection'" popper-class="library-floating" id="tts-voice-id" v-model="props.model.voice" filterable allow-create default-first-option placeholder="预置音色或自定义音色 ID"><el-option v-for="item in siliconVoices" :key="item.id" :label="item.name" :value="item.id"/></el-select><el-select :teleported="true" popper-class="library-floating" v-else id="tts-voice-id" v-model="props.model.voice" filterable><el-option v-for="v in props.voices" :key="v.id" :label="voiceLabel(v)" :value="v.id"/></el-select></ConfigRow>
      <ConfigRow label="语速"><el-select v-model="props.model.rate" aria-label="配音语速" :teleported="true" popper-class="library-floating"><el-option v-for="speed in VOICE_SPEEDS" :key="speed" :label="speed.toFixed(2)+'×'" :value="speed"/></el-select><output>{{ Number(props.model.rate).toFixed(2) }}×</output></ConfigRow>
      <ConfigRow v-if="props.model.provider!=='connection'" label="音调"><el-slider :model-value="props.model.pitch || 0" aria-label="配音音调" :min="-10" :max="10" :step="1" @update:model-value="props.model.pitch=$event"/><output>{{ props.model.pitch > 0 ? '+' : '' }}{{ props.model.pitch || 0 }} Hz</output></ConfigRow>
    </div>
    <div v-if="type==='subtitle'" class="form-grid subtitle-fields">
      <ConfigRow label="启用字幕"><el-switch v-model="props.model.enabled" aria-label="启用字幕"/></ConfigRow>
      <ConfigRow label="字体" target="subtitle-font"><el-select :teleported="true" popper-class="library-floating" id="subtitle-font" v-model="props.model.font"><el-option label="微软雅黑" value="Microsoft YaHei"/><el-option label="黑体" value="SimHei"/><el-option label="宋体" value="SimSun"/></el-select></ConfigRow>
      <ConfigRow label="字号" target="subtitle-size"><el-select :teleported="true" popper-class="library-floating" id="subtitle-size" v-model="props.model.size"><el-option v-for="size in [12,14,17,20,24,28,32]" :key="size" :label="String(size)" :value="size"/></el-select></ConfigRow>
      <ConfigRow label="颜色" target="subtitle-color"><el-select :teleported="true" popper-class="library-floating" id="subtitle-color" v-model="props.model.color"><el-option label="白色" value="white"/><el-option label="黄色" value="yellow"/></el-select></ConfigRow>
      <ConfigRow label="底部位置" target="subtitle-position"><el-select :teleported="true" popper-class="library-floating" id="subtitle-position" v-model="props.model.position"><el-option label="更低" value="low"/><el-option label="标准" value="bottom"/><el-option label="稍高" value="raised"/><el-option label="更高" value="higher"/></el-select></ConfigRow>
      <ConfigRow label="字幕蒙版" help="画面底边柔和渐变。"><el-switch v-model="props.model.maskEnabled" aria-label="字幕蒙版"/></ConfigRow>
      <template v-if="props.model.maskEnabled">
        <ConfigRow label="蒙版类型" target="subtitle-mask-mode"><el-select :teleported="true" popper-class="library-floating" id="subtitle-mask-mode" v-model="props.model.maskMode"><el-option label="纯色" value="color"/><el-option label="背景图片" value="image"/></el-select></ConfigRow>
        <ConfigRow v-if="props.model.maskMode==='color'" label="蒙版颜色"><el-color-picker :teleported="true" popper-class="library-floating" v-model="props.model.maskColor" aria-label="蒙版颜色" color-format="hex" @change="props.model.maskColor = $event || '#000000'"/><span class="color-value">{{ props.model.maskColor }}</span></ConfigRow>
        <ConfigRow v-else label="背景图片" target="subtitle-mask-image"><el-select :teleported="true" popper-class="library-floating" id="subtitle-mask-image" v-model="props.model.maskImageId" placeholder="选择背景图"><el-option v-for="img in props.backgroundImages" :key="img.id" :label="img.name" :value="img.id" :disabled="img.missing"/></el-select><HomeIconButton icon="upload" label="上传背景图" :disabled="props.disabled" @click="uploadFor('background')"/></ConfigRow>
        <ConfigRow label="不透明度"><el-slider v-model="props.model.maskOpacity" aria-label="蒙版不透明度" :min="0" :max="100"/><output>{{ props.model.maskOpacity }}%</output></ConfigRow>
      </template>
    </div>
    <div v-if="type==='music'" class="form-grid music-fields">
      <ConfigRow label="使用背景音乐"><el-switch v-model="props.model.enabled" aria-label="使用背景音乐"/></ConfigRow>
      <ConfigRow label="音乐文件"><el-button @click="pickMusic">{{ props.model.sourcePath ? '更换音乐' : '选择本地音乐' }}</el-button><span class="filename" :title="props.model.sourcePath || ''">{{ props.selectedMusic ? '已选择新音乐' : props.model.sourcePath ? props.model.sourcePath.split(/[\\/]/).pop() : '未选择' }}</span></ConfigRow>
      <ConfigRow v-if="props.projectMusic.length" label="项目音乐" target="project-music"><el-select :teleported="true" popper-class="library-floating" id="project-music" placeholder="选择项目音乐" @change="pickProjectMusic"><el-option v-for="track in props.projectMusic" :key="track" :label="track" :value="track"/></el-select></ConfigRow>
      <ConfigRow label="音量"><el-slider v-model="props.model.volume" aria-label="音乐音量" :min="0" :max="5" :step=".01"/><output>{{ Math.round(props.model.volume*100) }}%</output></ConfigRow>
      <ConfigRow label="尾部淡出"><el-slider :model-value="props.model.fadeOut ?? 1.5" aria-label="背景音乐尾部淡出" :min="0" :max="5" :step=".5" @update:model-value="props.model.fadeOut=$event"/><output>{{ props.model.fadeOut ?? 1.5 }} 秒</output></ConfigRow>
      <ConfigRow label="播放速度"><el-select v-model="props.model.speed" aria-label="音乐播放速度" :teleported="true" popper-class="library-floating"><el-option v-for="speed in MUSIC_SPEEDS" :key="speed" :label="speed.toFixed(2)+'×'" :value="speed"/></el-select></ConfigRow>
    </div>
    <template v-if="type==='cover'">
      <nav class="editor-tabs" aria-label="封面配置分组"><button type="button" :disabled="props.disabled" :class="{active:coverTab==='title'}" :aria-pressed="coverTab==='title'" @click="coverTab='title'">标题</button><button type="button" :disabled="props.disabled" :class="{active:coverTab==='mask'}" :aria-pressed="coverTab==='mask'" @click="coverTab='mask'">蒙版与 IP</button></nav>
      <div v-if="coverTab==='title'" class="form-grid">
        <ConfigRow label="上下位置" target="cover-title-position"><el-select :teleported="true" popper-class="library-floating" id="cover-title-position" v-model="props.model.titlePosition"><el-option label="上方" value="top"/><el-option label="中间" value="middle"/><el-option label="下方" value="bottom"/></el-select></ConfigRow>
        <ConfigRow label="水平位置" target="cover-title-align"><el-select :teleported="true" popper-class="library-floating" id="cover-title-align" v-model="props.model.titleAlign"><el-option label="靠左" value="left"/><el-option label="居中" value="center"/><el-option label="靠右" value="right"/></el-select></ConfigRow>
        <ConfigRow label="字体" target="cover-title-font"><el-select :teleported="true" popper-class="library-floating" id="cover-title-font" v-model="props.model.titleFont" filterable><el-option v-for="font in props.fonts" :key="font.id" :label="font.name" :value="font.id"/><el-option label="自定义字体" value="custom"/></el-select><HomeIconButton icon="upload" label="导入字体" :disabled="props.disabled" @click="importFont"/></ConfigRow>
        <ConfigRow v-if="props.model.titleFont==='custom'" label="已导入字体" target="cover-custom-font"><el-select :teleported="true" popper-class="library-floating" id="cover-custom-font" v-model="props.model.customFontId"><el-option v-for="font in props.importedFonts" :key="font.id" :label="font.name + (font.missing ? '（缺失）' : '')" :value="font.id" :disabled="font.missing"/></el-select></ConfigRow>
        <ConfigRow label="字号"><el-slider v-model="props.model.titleSize" aria-label="封面标题字号" :min="48" :max="240" :step="2"/><output>{{ props.model.titleSize }}</output></ConfigRow>
        <ConfigRow label="颜色"><el-color-picker :teleported="true" popper-class="library-floating" v-model="props.model.titleColor" aria-label="标题颜色" color-format="hex"/><span class="color-value">{{ props.model.titleColor }}</span></ConfigRow>
        <ConfigRow label="字重" target="cover-title-weight"><el-select :teleported="true" popper-class="library-floating" id="cover-title-weight" v-model="props.model.titleWeight"><el-option label="常规" value="normal"/><el-option label="加粗" value="bold"/></el-select></ConfigRow>
        <ConfigRow label="描边"><el-switch v-model="props.model.titleOutline" aria-label="标题描边"/></ConfigRow>
        <ConfigRow label="艺术字效果" target="cover-title-effect"><el-select :teleported="true" popper-class="library-floating" id="cover-title-effect" v-model="props.model.titleEffect"><el-option label="无" value="plain"/><el-option label="投影" value="shadow"/><el-option label="立体叠影" value="stereo"/><el-option label="双色叠影" value="double"/><el-option label="渐变" value="gradient"/></el-select></ConfigRow>
      </div>
      <div v-else class="form-grid">
        <ConfigRow label="蒙版" target="cover-mask-mode"><el-select :teleported="true" popper-class="library-floating" id="cover-mask-mode" v-model="props.model.maskMode"><el-option v-for="option in coverMaskOptions" :key="option.value" :label="option.label" :value="option.value"/><el-option v-if="props.model.maskMode==='white'" label="纯白（旧配置）" value="white"/><el-option v-if="props.model.maskMode==='custom'" label="背景图片（旧配置）" value="custom"/></el-select></ConfigRow>
        <ConfigRow v-if="props.model.maskMode==='color'" label="蒙版颜色"><el-color-picker :teleported="true" popper-class="library-floating" :model-value="props.model.maskColor || '#000000'" aria-label="封面蒙版颜色" color-format="hex" @update:model-value="props.model.maskColor = $event || '#000000'"/><span class="color-value">{{ props.model.maskColor || '#000000' }}</span></ConfigRow>
        <ConfigRow v-if="isImageCoverMask(props.model.maskMode)" label="背景图片" target="cover-mask-image"><el-select :teleported="true" popper-class="library-floating" id="cover-mask-image" v-model="props.model.maskImageId" placeholder="选择背景图"><el-option v-for="img in props.backgroundImages" :key="img.id" :label="img.name" :value="img.id" :disabled="img.missing"/></el-select><HomeIconButton icon="upload" label="上传背景图" :disabled="props.disabled" @click="uploadFor('background')"/></ConfigRow>
        <ConfigRow label="不透明度"><el-slider v-model="props.model.maskOpacity" aria-label="封面蒙版不透明度" :min="0" :max="100" :disabled="props.model.maskMode==='none'"/><output>{{ props.model.maskOpacity }}%</output></ConfigRow>
        <ConfigRow label="个人 IP 图片" target="cover-ip-image"><el-select :teleported="true" popper-class="library-floating" id="cover-ip-image" v-model="props.model.ipImageId" clearable placeholder="不使用"><el-option v-for="img in props.ipImages" :key="img.id" :label="img.name" :value="img.id" :disabled="img.missing"/></el-select><HomeIconButton icon="upload" label="上传 IP 图片" :disabled="props.disabled" @click="uploadFor('ip')"/></ConfigRow>
        <ConfigRow label="IP 位置" target="cover-ip-position"><el-select :teleported="true" popper-class="library-floating" id="cover-ip-position" v-model="props.model.logoPosition"><el-option label="底部左侧" value="left"/><el-option label="底部居中" value="center"/><el-option label="底部右侧" value="right"/></el-select></ConfigRow>
        <ConfigRow label="IP 大小"><el-slider v-model="props.model.logoSize" aria-label="IP 大小" :min="5" :max="50"/><output>{{ props.model.logoSize }}%</output></ConfigRow>
      </div>
    </template>
  </el-form>
</template>
<style scoped>
.config-fields{min-width:0;width:100%}.form-grid{display:flex;flex-direction:column;gap:16px;width:100%}.editor-tabs{display:flex;gap:4px;padding:4px;margin-bottom:16px;border-radius:var(--v12-radius-control);background:var(--v12-surface-secondary)}.editor-tabs button{flex:1;padding:10px;border:0;border-radius:var(--v12-radius-control);background:transparent;color:var(--v12-text-secondary);font:inherit;cursor:pointer}.editor-tabs .active{background:var(--v12-primary-light);color:var(--v12-text-primary)}.filename{overflow:hidden;min-width:0;text-overflow:ellipsis;white-space:nowrap;color:var(--v12-text-secondary);font-size:12px}.color-value{color:var(--v12-text-secondary);font-size:13px}.legacy-speed{margin-left:auto}
</style>
