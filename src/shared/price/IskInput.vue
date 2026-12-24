<script setup lang="ts">
/**
 * ISK 金额输入框（全站统一）：框内左侧是 ISK，数字边输边加千分位，认各语言的简写（见 parseIsk.ts）。
 * 输入简写时在旁边给出换算后的完整数字；失去焦点或按回车后，框里换成完整数字。
 * 看不懂或超出范围时标红说明，不改原来的值。
 */
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { InputInst } from 'naive-ui';
import { iskText, parseIsk, regroup, separatorsOf } from './parseIsk';

defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{
    value: number | null | undefined;
    min?: number;
    max?: number;
    /** 小数位数 */
    precision?: number;
    size?: 'tiny' | 'small' | 'medium';
    placeholder?: string;
    clearable?: boolean;
    disabled?: boolean;
    /** 读屏名称；外面已有 label 时不用填 */
    label?: string;
    /** 每次按键都交出数值，看不懂时交 null；给带“确定”按钮的小表单用。默认在失去焦点或回车时才交 */
    live?: boolean;
  }>(),
  { min: 0, max: undefined, precision: 2, size: 'small', placeholder: '', clearable: false, disabled: false, label: undefined, live: false },
);
const emit = defineEmits<{ 'update:value': [value: number | null]; invalid: [invalid: boolean] }>();
const { locale, t } = useI18n();

const input = ref<InputInst | null>(null);
const focused = ref(false);
const show = (value: number | null | undefined) =>
  typeof value === 'number' && Number.isFinite(value) ? iskText(value, locale.value, props.precision) : '';
const text = ref(show(props.value));

type Read = { value: number | null; error?: undefined } | { value?: undefined; error: string };
const read = (raw: string): Read => {
  if (!raw.trim()) return { value: null };
  const value = parseIsk(raw, locale.value);
  if (value === undefined) return { error: t('iskInput.invalid') };
  if (value < props.min) return { error: t('iskInput.min', { n: iskText(props.min, locale.value) }) };
  if (props.max !== undefined && value > props.max) return { error: t('iskInput.max', { n: iskText(props.max, locale.value) }) };
  return { value: Number(value.toFixed(props.precision)) };
};
const result = computed(() => read(text.value));
/** 正在输入时先不报错，离开后再说 */
const error = computed(() => (focused.value ? undefined : result.value.error));
/** 框里的字和完整数字的整数部分不同（简写、别的千分位），才给出完整数字 */
const preview = computed(() => {
  const value = result.value.value;
  if (!focused.value || typeof value !== 'number') return undefined;
  const full = iskText(value, locale.value, props.precision);
  const { decimal } = separatorsOf(locale.value);
  return full.split(decimal)[0] === text.value.trim().split(decimal)[0] ? undefined : full;
});

/** 提示淡出时还留着原来的字，不闪成空的 */
const hint = ref<{ error: boolean; text: string }>({ error: false, text: '' });
watch([error, preview], ([wrong, full]) => {
  if (wrong || full) hint.value = { error: !!wrong, text: wrong ?? `ISK ${full}` };
});

let sent = props.value ?? null;
const send = (value: number | null) => {
  if (value === sent) return;
  sent = value;
  emit('update:value', value);
};
const change = (raw: string) => {
  const box = input.value?.inputElRef;
  const next = regroup(raw, box?.selectionStart ?? raw.length, text.value, locale.value);
  text.value = next?.text ?? raw;
  if (next) void nextTick(() => box?.setSelectionRange(next.caret, next.caret));
  if (props.live) send(result.value.value ?? null);
};
const commit = () => {
  const { value } = result.value;
  if (value === undefined) return;
  text.value = show(value);
  send(value);
  // 清空后上层仍保留原值（必填的设置）：把原值写回框里，免得看起来是空的
  if (value === null)
    void nextTick(() => {
      sent = props.value ?? null;
      text.value ||= show(props.value);
    });
};
const blur = () => {
  commit();
  focused.value = false;
};
const clear = () => {
  text.value = '';
  send(null);
};
watch(error, (message) => emit('invalid', message !== undefined));
// 外面改了值（恢复、换物品）才换掉框里的字；自己刚交出去的不算，免得打断输入
watch(
  () => props.value,
  (value) => {
    if ((value ?? null) === sent && focused.value) return;
    if (props.live && (value ?? null) === sent && result.value.error) return;
    sent = value ?? null;
    text.value = show(value);
  },
);
watch(locale, () => (text.value = show(props.value)));
</script>

<template>
  <n-popover trigger="manual" :show="!!(preview || error)" placement="top-end" :show-arrow="false" class="isk-input-hint">
    <template #trigger>
      <n-input
        ref="input"
        class="isk-input"
        v-bind="$attrs"
        :value="text"
        :size="size"
        :placeholder="placeholder"
        :clearable="clearable"
        :disabled="disabled"
        :status="error ? 'error' : undefined"
        :input-props="{ 'aria-label': label, 'aria-invalid': !!error, autocomplete: 'off', spellcheck: false }"
        @update:value="change"
        @focus="focused = true"
        @blur="blur"
        @clear="clear"
        @keydown.enter="commit"
      >
        <template #prefix><span class="isk-input-prefix" aria-hidden="true">ISK</span></template>
        <template v-if="$slots.suffix" #suffix><slot name="suffix" /></template>
      </n-input>
    </template>
    <span :class="hint.error ? 'is-error' : 'mono'" :role="hint.error ? 'alert' : undefined">{{ hint.text }}</span>
  </n-popover>
</template>

<style scoped>
.isk-input {
  min-width: 0;
}
.isk-input :deep(input) {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.isk-input :deep(.n-input__placeholder) {
  text-align: right;
}
.isk-input-prefix {
  color: var(--muted);
  font-size: 0.85em;
}
.is-error {
  color: var(--danger, #d76a6a);
}
</style>

<style>
.isk-input-hint {
  max-width: min(320px, 90vw);
  pointer-events: none;
}
</style>
