<template>
  <div class="editor">
    <p class="hint">
      {{ $t('help.controls') }}
      <HelpHint :label="$t('help.controls')">{{ $t('overview.labels.hint', MARKUP) }}</HelpHint>
    </p>
    <p v-if="types.length === 0" class="hint">{{ $t('overview.labels.none') }}</p>
    <SortableRows :items="types" @move="reorder">
      <template #default="{ item: type }">
        <span v-if="type === LINE_BREAK" class="break">
          <span>↵ {{ $t('overview.labels.linebreak') }}</span>
          <n-button size="tiny" @click="toggleBreak(false)">{{ $t('overview.delete') }}</n-button>
        </span>
        <div v-else-if="labelOf(type)" class="label">
          <div class="line">
            <n-checkbox
              :checked="labelOf(type)!.shown"
              class="type"
              @update:checked="(on: boolean) => change(type, (label) => (label.shown = on))"
              >{{ typeName(type) }}</n-checkbox
            >
            <n-input
              v-for="side in SIDES"
              :key="side"
              :value="labelOf(type)![side] ?? ''"
              type="textarea"
              :autosize="{ minRows: 1, maxRows: 4 }"
              size="small"
              class="text"
              :placeholder="$t(`overview.labels.${side}`)"
              :input-props="{
                'aria-label': `${typeName(type)} · ${$t(`overview.labels.${side}`)}`,
              }"
              @update:value="(text: string) => change(type, (label) => (label[side] = text), side)"
            />
          </div>
          <div class="line">
            <n-button
              v-for="style in STYLES"
              :key="style"
              size="tiny"
              :type="labelOf(type)![style] ? 'primary' : 'default'"
              :aria-pressed="labelOf(type)![style]"
              @click="change(type, (label) => (label[style] = !label[style]))"
              >{{ $t(`overview.labels.${style}`) }}</n-button
            >
            <n-input-number
              :value="labelOf(type)!.fontSize"
              size="small"
              clearable
              :min="6"
              :max="40"
              :precision="0"
              class="size"
              :placeholder="$t('overview.labels.size')"
              @update:value="
                (size: number | null) => change(type, (label) => (label.fontSize = size), 'size')
              "
            />
            <ColorField
              :value="hexOf(labelOf(type)!)"
              :label="$t('overview.labels.color')"
              :title="$t('overview.labels.color')"
              clearable
              @update:value="
                (hex) =>
                  change(type, (label) => (label.color = hex ? hexToRgb(hex) : null), 'color')
              "
            />
            <template v-if="hasInline(labelOf(type)!)">
              <span class="muted">{{ $t('overview.labels.inline') }}</span>
              <MarkupColors
                v-for="side in SIDES"
                :key="side"
                :text="labelOf(type)![side] ?? ''"
                @update:text="
                  (text) => change(type, (label) => (label[side] = text), `${side}-color`)
                "
              />
            </template>
          </div>
        </div>
      </template>
    </SortableRows>
    <div v-if="types.length > 0 && !types.includes(LINE_BREAK)">
      <n-button size="small" @click="toggleBreak(true)">{{
        $t('overview.labels.addLinebreak')
      }}</n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { labelsInOrder, moveLabel, setLineBreak } from '@/modules/overview/domain/edit';
import { hexToRgb, markupColors, rgbToHex } from '@/modules/overview/domain/preview';
import {
  LINE_BREAK,
  type OverviewProfile,
  type ShipLabel,
} from '@/modules/overview/domain/profile';
import ColorField from './ColorField.vue';
import MarkupColors from './MarkupColors.vue';
import SortableRows from './SortableRows.vue';
import type { Edit } from './useEditor';

/** 说明文字里举例的标记；直接写进译文会被当成 HTML */
const MARKUP = { color: '<color=0xFFf39c12>', size: '<fontsize=12>', bold: '<b>', br: '<br>' };

const props = defineProps<{ profile: OverviewProfile; edit: Edit }>();
const { t, te } = useI18n();

const SIDES = ['pre', 'post'] as const;
const STYLES = ['bold', 'italic', 'underline'] as const;

const types = computed(() => labelsInOrder(props.profile).map((label) => label.type));
const labelOf = (type: string | null) =>
  props.profile.shipLabels.find((item) => item.type === type);
const typeName = (type: string | null) => {
  const key = `overview.labels.type.${type === null ? 'none' : type.replace(' ', '_')}`;
  return te(key) ? t(key) : String(type);
};
const hexOf = (label: ShipLabel) => (label.color ? rgbToHex(label.color) : null);
const hasInline = (label: ShipLabel) =>
  markupColors(label.pre ?? '').length + markupColors(label.post ?? '').length > 0;

const change = (type: string | null, apply: (label: ShipLabel) => unknown, key = '') =>
  props.edit(
    (draft) => void apply(draft.shipLabels.find((item) => item.type === type)!),
    key && `label-${type}-${key}`,
  );
const reorder = (from: number, to: number) => props.edit((draft) => moveLabel(draft, from, to));
const toggleBreak = (on: boolean) => props.edit((draft) => setLineBreak(draft, on));
</script>

<style scoped>
.editor {
  display: grid;
  gap: var(--s4);
}
.label {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: var(--s2);
  padding: var(--s3) 0;
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s4);
}
.break {
  flex: 1;
  display: flex;
  align-items: center;
  gap: var(--s4);
  padding: var(--s3) 0;
}
.type {
  flex: 0 0 110px;
}
.text {
  flex: 1 1 150px;
}
.size {
  width: 110px;
}
.hint,
.muted {
  margin: 0;
  color: var(--muted);
  font-size: var(--t-sm);
}
</style>
