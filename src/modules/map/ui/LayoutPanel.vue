<template>
  <HudPanel data-test="more-panel">
    <p v-if="level !== 'system'" class="muted">
      {{ $t('map.group.short')
      }}<HelpHint :label="$t('help.about')">{{ $t('map.group.note') }}</HelpHint>
    </p>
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
      <legend>
        {{ $t('map.labels.title')
        }}<HelpHint :label="$t('help.about')">{{ $t('map.labels.note') }}</HelpHint>
      </legend>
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
    </fieldset>
  </HudPanel>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { BRIDGE_LAYERS, type BridgeLayer } from '../domain/bridges';
import type { GroupLevel } from '../domain/grouping';
import { LINK_SCOPES, REGION_LABELS, type LabelSettings } from '../domain/mapLabels';
import HudPanel from '@/shared/hud/HudPanel.vue';
import OptionRow from './OptionRow.vue';

/** 画哪些连线和跳桥（和游戏里的布局面板一样），加上名称的选项；点怎么合并在下面的 MapLayoutBar 选 */
defineProps<{
  level: GroupLevel;
  /** 图上有选中的东西 */
  chosen: boolean;
  /** 正按安全等级着色 */
  security: boolean;
}>();
/** 安全等级 -0.1 到 -1.0 各用一种颜色 */
const splitNull = defineModel<boolean>('splitNull', { required: true });
const bridges = defineModel<BridgeLayer>('bridges', { required: true });
/** 直接改传进来的设置 */
const names = defineModel<LabelSettings>('names', { required: true });
const { t } = useI18n();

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
.muted {
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
