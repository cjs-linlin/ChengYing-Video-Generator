<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue';
import { ElMessageBox } from 'element-plus';
const props = defineProps({ modelValue:Boolean, disabled:Boolean });
const emit = defineEmits(['update:modelValue','changed']);
const items=ref([]),selectedId=ref(''),revision=ref(null),hasKey=ref(false),loading=ref(false),busy=ref(false),error=ref(''),notice=ref(''),baseline=ref('');
const form=reactive({name:'',baseUrl:'',apiKey:'',keyAction:'keep'});
let generation=0,disposed=false;
const locked=computed(()=>props.disabled||busy.value||loading.value);
const snapshot=()=>JSON.stringify({id:selectedId.value,...form});
const dirty=computed(()=>snapshot()!==baseline.value);
const alive=version=>!disposed&&props.modelValue&&version===generation;
function reset(item){
  selectedId.value=item?.id||'';revision.value=item?.revision||null;hasKey.value=!!item?.hasKey;
  Object.assign(form,{name:item?.name||'',baseUrl:item?.baseUrl||'',apiKey:'',keyAction:'keep'});baseline.value=snapshot();
}
async function confirmDiscard(){
  if(!dirty.value)return true;
  try{await ElMessageBox.confirm('连接有未保存的修改，放弃后不会保存新输入的密钥。','未保存的修改',{confirmButtonText:'放弃修改',cancelButtonText:'继续编辑',type:'warning'});return true;}catch{return false;}
}
async function load(version=generation){
  loading.value=true;
  try{const result=await window.studio.ttsListConnections();if(!alive(version))return false;if(result.error)throw new Error(result.error);items.value=result.items||[];return true;}
  catch(e){if(alive(version))error.value=e.message;return false;}
  finally{if(alive(version))loading.value=false;}
}
async function choose(id){
  if(locked.value)return;const version=generation;if(!await confirmDiscard()||!alive(version))return;
  reset(items.value.find(item=>item.id===id));error.value='';notice.value='';
}
async function reloadCurrent(){
  if(locked.value)return;const version=generation,id=selectedId.value;if(!await confirmDiscard()||!alive(version))return;
  error.value='';if(await load(version)&&alive(version))reset(items.value.find(item=>item.id===id));
}
async function save(){
  if(locked.value)return;const version=generation;busy.value=true;error.value='';notice.value='';
  const input={name:form.name,baseUrl:form.baseUrl,keyAction:form.keyAction};
  if(selectedId.value){input.id=selectedId.value;input.expectedRevision=revision.value;}
  if(form.keyAction==='set')input.apiKey=form.apiKey;
  try{
    const result=await window.studio.ttsSaveConnection(input);if(!alive(version))return;if(result.error)throw new Error(result.error);
    reset(result.item);await load(version);if(!alive(version))return;notice.value='连接已保存。服务协议尚未接入，暂不能试听或生成。';emit('changed');
  }catch(e){if(alive(version))error.value=e.message;}
  finally{if(alive(version))busy.value=false;}
}
async function remove(){
  if(locked.value||!selectedId.value)return;const version=generation;busy.value=true;error.value='';notice.value='';
  try{
    await ElMessageBox.confirm('删除此连接及其保存的密钥？被配音预设或模板引用的连接需先解除引用。','删除服务连接',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'});if(!alive(version))return;
    const result=await window.studio.ttsDeleteConnection({id:selectedId.value,expectedRevision:revision.value});if(!alive(version))return;if(result.error)throw new Error(result.error);
    reset(null);await load(version);if(!alive(version))return;notice.value='连接及保存的密钥已删除。';emit('changed');
  }catch(e){if(alive(version)&&e!=='cancel'&&e!=='close')error.value=e.message||String(e);}
  finally{if(alive(version))busy.value=false;}
}
function keyMode(mode){form.keyAction=mode;form.apiKey='';}
async function close(done){if(props.disabled||busy.value)return;const version=generation;if(!await confirmDiscard()||!alive(version))return;form.apiKey='';emit('update:modelValue',false);if(typeof done==='function')done();}
watch(()=>props.modelValue,open=>{
  const version=++generation;error.value='';notice.value='';reset(null);
  if(open)void load(version);else{form.apiKey='';busy.value=false;loading.value=false;}
},{immediate:true});
onBeforeUnmount(()=>{disposed=true;generation++;form.apiKey='';});
</script>

<template>
  <el-dialog :model-value="props.modelValue" title="配音服务连接" width="min(620px, 94vw)" append-to-body :before-close="close" :close-on-click-modal="false" @update:model-value="emit('update:modelValue',$event)">
    <div class="tts-connections">
      <el-alert title="第三方服务尚未接入：可以先保存连接，接入协议后再启用试听与生成。" type="info" :closable="false"/>
      <el-alert v-if="error" :title="error" type="error" :closable="false"/>
      <el-alert v-if="notice" :title="notice" type="success" :closable="false"/>
      <p v-if="loading" class="helper" role="status">正在读取服务连接…</p>
      <div class="connection-picker"><div><label>已保存的连接</label><el-select :model-value="selectedId" placeholder="新建连接" :disabled="locked" @change="choose"><el-option label="新建连接" value=""/><el-option v-for="item in items" :key="item.id" :label="item.name + '（未接入）'" :value="item.id"/></el-select></div><el-button :disabled="locked" @click="reloadCurrent">刷新列表</el-button></div>
      <el-form :disabled="locked" class="connection-form" @submit.prevent>
        <div><label for="tts-connection-name">服务名称 / 服务商</label><el-input id="tts-connection-name" v-model="form.name" maxlength="60" placeholder="为自己的服务连接命名"/></div>
        <div><label for="tts-base-url">Base URL</label><el-input id="tts-base-url" v-model="form.baseUrl" placeholder="https://api.example.com/v1"/><p class="helper">保存地址不会发送请求。请使用不含密钥的服务地址。</p></div>
        <div><label for="tts-api-key">API Key <small>{{ hasKey ? '已保存，不回填' : '尚未保存密钥' }}</small></label><el-input id="tts-api-key" v-model="form.apiKey" type="password" show-password autocomplete="off" :placeholder="hasKey ? '留空保持已存密钥' : '输入后保存到本机'" @input="form.keyAction='set'"/><div class="key-actions"><el-button v-if="hasKey" link :disabled="locked" @click="keyMode('keep')">保留已存密钥</el-button><el-button link type="danger" :disabled="locked" @click="keyMode('clear')">清除密钥</el-button><span v-if="form.keyAction==='clear'">保存后清除</span><span v-else-if="form.keyAction==='set'">保存后替换</span></div></div>
      </el-form>
      <p class="helper">连接与密钥仅保存在本机用户数据目录的 secrets.json。预设、模板和任务不保存密钥。</p>
      <el-button v-if="error && selectedId" link :disabled="locked" @click="reloadCurrent">重新读取已保存连接</el-button>
    </div>
    <template #footer><div class="connection-actions"><el-button v-if="selectedId" class="delete-connection" type="danger" plain :disabled="locked" @click="remove">删除连接</el-button><el-button :disabled="props.disabled || busy" @click="close">关闭</el-button><el-button type="primary" :loading="busy" :disabled="locked" @click="save">保存连接</el-button></div></template>
  </el-dialog>
</template>

<style scoped>
.tts-connections{display:flex;flex-direction:column;gap:14px}.connection-picker{display:flex;align-items:end;gap:10px}.connection-picker>div{flex:1;min-width:0}.connection-picker .el-select{width:100%}.tts-connections label{display:block;font-size:14px;font-weight:600;margin-bottom:6px}.tts-connections label small{margin-left:8px;font-weight:400;color:#68625a}.connection-form{display:flex;flex-direction:column;gap:16px}.key-actions{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:6px}.key-actions span{font-size:12px;color:#68625a}.helper{font-size:12px;color:#68625a;line-height:1.6;margin:5px 0 0}.connection-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.connection-actions .el-button+.el-button{margin:0}.delete-connection{margin-right:auto}@media(max-width:600px){.connection-picker{align-items:stretch;flex-direction:column}.connection-picker>.el-button{align-self:flex-start}}
</style>
