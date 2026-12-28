<script setup>
import { nextTick, ref, watch } from 'vue';
const props = defineProps({ modelValue: { type: String, default: '' }, label: String, placeholder: String, multiline: Boolean, disabled: Boolean, live: Boolean, maxLength: { type: Number, default: 200 } });
const emit = defineEmits(['save', 'select', 'live', 'cancel']);
const editing = ref(false), draft = ref(''), composing = ref(false), input = ref(null), trigger = ref(null);
async function start() {
  if (props.disabled) return;
  emit('select'); draft.value = props.modelValue; editing.value = true;
  await nextTick(); input.value?.focus(); input.value?.select();
}
function finish(save, focus = false) {
  if (!editing.value) return;
  const value = draft.value;
  editing.value = false; composing.value = false;
  if (save && value !== props.modelValue) emit('save', value);
  else emit('cancel');
  if (focus) nextTick(() => trigger.value?.focus());
}
function onInput(event) {
  if (props.live && !composing.value && !event.isComposing) emit('live', event.target.value);
}
function onCompositionEnd(event) {
  composing.value = false;
  if (props.live) emit('live', event.target.value);
}
function keydown(event) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false, true); }
  if (event.key === 'Enter' && !event.isComposing && !composing.value && event.keyCode !== 229) { event.preventDefault(); event.stopPropagation(); finish(true, true); }
}
watch(() => props.disabled, disabled => { if (disabled) finish(false); });
watch(() => props.modelValue, () => { if (editing.value) finish(false); });
</script>

<template>
  <textarea v-if="editing && multiline" ref="input" v-model="draft" rows="2" class="stage5-inline-input" :aria-label="label" :maxlength="maxLength" @keydown="keydown" @input="onInput" @compositionstart="composing = true" @compositionend="onCompositionEnd" @blur="finish(true)" />
  <input v-else-if="editing" ref="input" v-model="draft" class="stage5-inline-input" :aria-label="label" :maxlength="maxLength" @keydown="keydown" @input="onInput" @compositionstart="composing = true" @compositionend="onCompositionEnd" @blur="finish(true)" />
  <button v-else ref="trigger" type="button" class="stage5-inline-copy" :class="{ 'is-empty': !modelValue.trim() }" :aria-label="label" :title="modelValue || placeholder" :disabled="disabled" @click="start">{{ modelValue || placeholder }}</button>
</template>
