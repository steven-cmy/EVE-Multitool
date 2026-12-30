<template>
  <div class="view-bar">
    <MapCompass v-if="mode === '3d'" :turn="turn" @north="emit('north')" @top="emit('top')" />
    <div v-if="busy || failed" class="message" role="status">
      <p v-if="busy">{{ $t('map.where.busy') }}</p>
      <p v-else>{{ $t('map.where.failed') }}</p>
    </div>
    <div class="row" role="toolbar" :aria-label="$t('map.where.label')">
      <HudButton
        game="focus"
        :label="selectedLabel ?? $t('map.where.selected')"
        data-test="go-selected"
        @click="emit('recenter')"
      />
      <HudButton
        game="person"
        :size="16"
        :label="hereLabel ?? $t('map.where.here')"
        data-test="go-here"
        @click="go"
      />
      <button
        type="button"
        class="view-mode"
        title="2D / 3D"
        data-test="map-2d"
        @click="mode = mode === '2d' ? '3d' : '2d'"
      >
        {{ mode === '2d' ? '2D' : '3D' }}
      </button>
      <FullButton v-model="full" data-test="map-full" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { getCharacterLocation } from '@/core/esi/location';
import { SCOPE_LOCATION } from '@/core/esi/scopes';
import { useAuth, useAuthResume } from '@/core/sso/authPrompt';
import { useTokenStore } from '@/core/sso/TokenStore';
import FullButton from '@/shared/hud/FullButton.vue';
import type { MapMode } from '@/shared/route/types';
import HudButton from './HudButton.vue';
import MapCompass from './MapCompass.vue';

/** 图右下角，星图和星系内地图共用：罗盘、把选中的置中、把角色所在的星系置中、2D 和 3D、全屏 */
defineProps<{
  /** 视角转了多少度；北朝上时为 0 */
  turn: number;
  /** 人头按钮的名称 */
  hereLabel?: string;
  /** 置中按钮的名称 */
  selectedLabel?: string;
}>();
const mode = defineModel<MapMode>('mode', { required: true });
const full = defineModel<boolean>('full', { required: true });
const emit = defineEmits<{
  go: [system: number, station?: number];
  recenter: [];
  north: [];
  top: [];
}>();

const tokens = useTokenStore();
const { ensure } = useAuth();
const { t } = useI18n();
const busy = ref(false);
const failed = ref(false);
const go = async () => {
  failed.value = false;
  const ready = ensure({
    scopes: [SCOPE_LOCATION],
    reason: t('map.auth.here'),
    resume: { action: 'map-here' },
  });
  if (!ready || busy.value) return;
  busy.value = true;
  try {
    const { solar_system_id: system, station_id: station } = await getCharacterLocation(
      tokens.activeCharacter!.id,
    );
    emit('go', system, station);
  } catch {
    failed.value = true;
  } finally {
    busy.value = false;
  }
};
useAuthResume('map-here', go);
</script>

<style scoped>
.view-bar {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: var(--s1);
}
.row {
  display: flex;
  gap: var(--s1);
}
.view-mode {
  width: 32px;
  height: 32px;
  padding: 0;
  font: inherit;
  font-size: var(--t-sm);
  font-weight: 700;
  color: #e6ebf3;
  background: rgb(11 15 22 / 0.9);
  border: 0;
  cursor: pointer;
}
.view-mode:hover {
  color: #fff;
  background: rgb(60 70 88 / 0.75);
}
.view-mode:focus-visible {
  outline: 2px solid var(--accent);
}
.message {
  max-width: 240px;
  padding: var(--s2);
  background: var(--panel);
  border: 1px solid var(--line);
}
.message p {
  margin: 0 0 var(--s1);
}
</style>
