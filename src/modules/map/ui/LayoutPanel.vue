<template>
  <div class="layout-panel" data-test="more-panel">
    <HudButton
      class="close"
      :icon="X"
      :label="$t('map.nav.close')"
      data-test="layout-close"
      @click="emit('close')"
    />
    <OptionRow
      v-model:value="level"
      name="layout"
      :label="$t('map.layout.label')"
      :options="levels"
    />
    <p v-if="level !== 'system'" class="muted">{{ $t('map.group.note') }}</p>
    <OptionRow
      v-model:value="names.links"
      name="links"
      :label="$t('map.layout.links')"
      :options="links"
    />
    <p v-if="names.links !== 'all' && !chosen" class="muted" role="status">
      {{ $t('map.layout.nothing') }}
    </p>
    <OptionRow
      v-model:value="bridges"
      name="bridge-layer"
      :label="$t('map.layout.bridges')"
      :options="layers"
    />
    <fieldset v-if="security">
      <legend>{{ $t('map.color.security') }}</legend>
      <div class="checks">
        <n-checkbox v-model:checked="splitNull" data-test="split-null">{{
          $t('map.layout.splitNull')
        }}</n-checkbox>
      </div>
    </fieldset>
    <fieldset>
      <legend>{{ $t('map.labels.title') }}</legend>
      <label class="field">
        <span>{{ $t('map.labels.region') }}</span>
        <n-select
          v-model:value="names.region"
          size="small"
          :options="regions"
          data-test="region-labels"
        />
      </label>
      <div class="checks">
        <n-checkbox v-model:checked="names.constellation">{{
          $t('map.labels.constellation')
        }}</n-checkbox>
        <n-checkbox v-model:checked="names.system">{{ $t('map.labels.system') }}</n-checkbox>
        <n-checkbox v-model:checked="names.landmark" data-test="landmark-toggle">{{
          $t('map.labels.landmark')
        }}</n-checkbox>
      </div>
      <p class="muted">{{ $t('map.labels.note') }}</p>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { X } from '@vicons/tabler';
import { BRIDGE_LAYERS, type BridgeLayer } from '../domain/bridges';
import { GROUP_LEVELS, type GroupLevel } from '../domain/grouping';
import { LINK_SCOPES, REGION_LABELS, type LabelSettings } from '../domain/mapLabels';
import HudButton from './HudButton.vue';
import OptionRow from './OptionRow.vue';

/** 点怎么合并、画哪些连线和跳桥（和游戏里的布局面板一样），加上名称的选项 */
defineProps<{
  /** 图上有选中的东西 */
  chosen: boolean;
  /** 正按安全等级着色 */
  security: boolean;
}>();
/** 安全等级 -0.1 到 -1.0 各用一种颜色 */
const splitNull = defineModel<boolean>('splitNull', { required: true });
const level = defineModel<GroupLevel>('level', { required: true });
const bridges = defineModel<BridgeLayer>('bridges', { required: true });
/** 直接改传进来的设置 */
const names = defineModel<LabelSettings>('names', { required: true });
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();

const levels = computed(() =>
  GROUP_LEVELS.map((value) => ({
    value,
    label: t(`map.group.${value}`),
    icon: `layout-${value}` as const,
  })),
);
const links = computed(() =>
  LINK_SCOPES.map((value) => ({
    value,
    label: t(value === 'region' ? 'map.group.region' : `map.layout.${value}`),
    icon: `links-${value}` as const,
  })),
);
const layers = computed(() =>
  BRIDGE_LAYERS.map((value) => ({
    value,
    label: t(value === 'access' ? 'map.bridge.access' : `map.layout.${value}`),
    icon: `bridges-${value}` as const,
  })),
);
const regions = computed(() =>
  REGION_LABELS.map((value) => ({ value, label: t(`map.labels.regions.${value}`) })),
);
</script>

<style scoped>
.layout-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  width: 290px;
  max-width: calc(100vw - 32px);
  /* 图矮时留出下面几排按钮，多的在里面滚动 */
  max-height: min(55dvh, 100cqh - 130px);
  overflow-y: auto;
  margin-bottom: var(--s1);
  padding: var(--s3);
  background: var(--panel);
  border: 1px solid var(--border);
}
.close {
  position: absolute;
  top: 0;
  right: 0;
  background: none;
}
fieldset {
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}
legend {
  padding: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.field {
  display: flex;
  gap: var(--s2);
  align-items: center;
  justify-content: space-between;
}
.field .n-select {
  width: 150px;
  flex: none;
}
.checks {
  display: flex;
  flex-direction: column;
  margin: var(--s1) 0;
}
.muted {
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
