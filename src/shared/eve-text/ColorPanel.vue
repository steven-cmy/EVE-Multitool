<template>
  <div class="color-panel">
    <section v-for="group in groups" :key="group.id">
      <h4>{{ $t(`eveText.palette.${group.id}`) }}</h4>
      <div class="swatches" :class="{ grid: group.id === 'game' }">
        <button
          v-for="swatch in group.colors"
          :key="swatch.color"
          type="button"
          class="swatch"
          :class="{ on: swatch.color === value }"
          :title="label(swatch)"
          :aria-label="label(swatch)"
          @mousedown.prevent
          @click="pick(swatch.color)"
        >
          <span :style="{ background: cssColor(swatch.color) }"></span>
        </button>
      </div>
    </section>
    <section>
      <h4>{{ $t('eveText.palette.custom') }}</h4>
      <div class="custom">
        <input
          type="color"
          :value="draft.rgb"
          :aria-label="$t('eveText.palette.custom')"
          @input="draft = { ...draft, rgb: ($event.target as HTMLInputElement).value }"
        />
        <n-slider
          :value="Math.round(draft.alpha * 100)"
          :aria-label="$t('eveText.alpha')"
          :format-tooltip="(value: number) => `${value}%`"
          @update:value="(value: number) => (draft = { ...draft, alpha: value / 100 })"
        />
        <n-button v-if="canPick" size="tiny" @click="dropper">{{
          $t('eveText.eyedropper')
        }}</n-button>
      </div>
      <p class="fine">
        {{ $t('eveText.alphaValue', { percent: Math.round(draft.alpha * 100) }) }}
      </p>
      <div class="custom">
        <n-input
          v-model:value="code"
          size="small"
          placeholder="#AARRGGBB"
          :status="normalizeColor(code) ? undefined : 'error'"
          :input-props="{ 'aria-label': $t('eveText.colorCode') }"
          @keyup.enter="apply"
        />
        <n-button size="small" type="primary" :disabled="!normalizeColor(code)" @click="apply">{{
          $t('eveText.apply')
        }}</n-button>
      </div>
    </section>
    <n-button v-if="clearable" size="small" block @click="emit('pick', null)">{{
      $t('eveText.clearColor')
    }}</n-button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { normalizeColor } from './format';
import {
  PALETTE,
  cssColor,
  joinColor,
  recentColors,
  rememberColor,
  splitColor,
  type Swatch,
} from './palette';

const props = defineProps<{ value?: string; clearable?: boolean }>();
/** null 表示回到默认颜色 */
const emit = defineEmits<{ pick: [color: string | null] }>();
const { t } = useI18n();

const recent = ref(recentColors());
const groups = computed(() => [
  ...PALETTE,
  ...(recent.value.length
    ? [{ id: 'recent', colors: recent.value.map((color): Swatch => ({ name: '', color })) }]
    : []),
]);
const label = ({ name, color }: Swatch) =>
  name ? `${t(`eveText.color.${name}`)} ${color}` : color;

const draft = ref(splitColor(props.value ?? '#ffffffff'));
const code = ref('');
watch(draft, ({ rgb, alpha }) => (code.value = joinColor(rgb, alpha)), { immediate: true });

function pick(color: string) {
  recent.value = rememberColor(color);
  draft.value = splitColor(color);
  emit('pick', color);
}
function apply() {
  const color = normalizeColor(code.value);
  if (color) pick(color);
}

interface Dropper {
  open(): Promise<{ sRGBHex: string }>;
}
const EyeDropper = (window as { EyeDropper?: new () => Dropper }).EyeDropper;
const canPick = !!EyeDropper;
async function dropper() {
  // 用户按 Esc 取消时会拒绝，不用处理
  const found = await new EyeDropper!().open().catch(() => undefined);
  if (found) draft.value = { ...draft.value, rgb: found.sRGBHex };
}
</script>

<style scoped>
.color-panel {
  display: grid;
  gap: var(--s4);
  width: 232px;
}
h4 {
  margin-bottom: var(--s2);
  color: var(--muted);
  font-size: var(--t-xs);
  font-weight: normal;
}
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.swatches.grid {
  display: grid;
  grid-template-columns: repeat(4, 26px);
}
.swatch {
  width: 26px;
  height: 26px;
  padding: 2px;
  border: 1px solid var(--line);
  background: #000;
  cursor: pointer;
}
.swatch span {
  display: block;
  width: 100%;
  height: 100%;
}
.swatch:hover,
.swatch.on {
  border-color: var(--accent);
}
.custom {
  display: flex;
  align-items: center;
  gap: var(--s4);
}
.custom input[type='color'] {
  flex: none;
  width: 34px;
  height: 26px;
  padding: 0;
  border: 1px solid var(--line);
  background: none;
}
.fine {
  color: var(--muted);
  font-size: var(--t-xs);
}
</style>
