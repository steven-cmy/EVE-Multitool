<template>
  <div class="view-bar">
    <button
      v-if="mode === '3d'"
      type="button"
      class="compass"
      :title="$t('map.where.north')"
      :aria-label="$t('map.where.north')"
      data-test="map-compass"
      @click="emit('north')"
    >
      <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
        <circle cx="22" cy="22" r="16" />
        <g :transform="`rotate(${turn} 22 22)`">
          <path
            v-for="angle in [90, 180, 270]"
            :key="angle"
            d="M22 2v4"
            :transform="`rotate(${angle} 22 22)`"
          />
          <path class="north" d="M18.5 7.5 22 1l3.500 6.500z" />
        </g>
      </svg>
    </button>
    <div v-if="asked && (busy || failure || missing.length)" class="message" role="status">
      <p v-if="busy">{{ $t('map.where.busy') }}</p>
      <template v-else-if="missing.length">
        <p>{{ $t(`map.where.need.${asked}`) }}</p>
        <SSOLogin :scope="wantedScopes" :character="pilot?.id" size="small" />
      </template>
      <p v-else>{{ $t(`map.where.${failure}`) }}</p>
    </div>
    <div class="row" role="toolbar" :aria-label="$t('map.where.label')">
      <HudButton
        :icon="CurrentLocation"
        :label="$t('map.where.here')"
        data-test="go-here"
        @click="go('here')"
      />
      <HudButton
        :icon="Home"
        :label="$t('map.where.home')"
        data-test="go-home"
        @click="go('home')"
      />
      <HudButton
        label="2D"
        toggle
        :on="mode === '2d'"
        data-test="map-2d"
        @click="mode = mode === '2d' ? '3d' : '2d'"
        >2D</HudButton
      >
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { CurrentLocation, Home } from '@vicons/tabler';
import { getCharacterLocation } from '@/core/esi/location';
import { DEFAULT_SCOPES, SCOPE_CLONES, SCOPE_LOCATION, SCOPE_STRUCTURES } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { MapMode } from '@/shared/route/types';
import SSOLogin from '@/shared/ui/SSOLogin.vue';
import { loadHomeSystem } from '../domain/holdingsLoad';
import HudButton from './HudButton.vue';

/** 图右下角：罗盘、角色现在的位置、基地空间站、2D 和 3D，和游戏里的星图一样 */
defineProps<{
  /** 视角转了多少度；北朝上时为 0 */
  turn: number;
}>();
const mode = defineModel<MapMode>('mode', { required: true });
const emit = defineEmits<{ go: [system: number]; north: [] }>();

const tokens = useTokenStore();
const pilot = computed(() => {
  const active = tokens.activeCharacter;
  return active && !active.needsLogin ? active : undefined;
});
/** 基地在玩家建筑里时，还要能读建筑所在的星系 */
const SCOPES = { here: [SCOPE_LOCATION], home: [SCOPE_CLONES, SCOPE_STRUCTURES] };
const asked = ref<keyof typeof SCOPES>();
const busy = ref(false);
const failure = ref<'failed' | 'noHome'>();
// 点了按钮、又缺授权时才请求
const missing = computed(() =>
  (asked.value ? SCOPES[asked.value] : []).filter(
    (scope) => !pilot.value || !tokens.hasScope(pilot.value.id, scope),
  ),
);
const wantedScopes = computed(() =>
  [
    ...new Set([
      ...(pilot.value?.scopes ?? DEFAULT_SCOPES),
      ...(asked.value ? SCOPES[asked.value] : []),
    ]),
  ].join(' '),
);
const go = async (kind: keyof typeof SCOPES) => {
  // 再点一次收起提示
  if (asked.value === kind && missing.value.length) return (asked.value = undefined);
  asked.value = kind;
  failure.value = undefined;
  if (missing.value.length || busy.value) return;
  const { id } = pilot.value!;
  busy.value = true;
  try {
    const system =
      kind === 'here' ? (await getCharacterLocation(id)).solar_system_id : await loadHomeSystem(id);
    if (system) {
      asked.value = undefined;
      emit('go', system);
    } else failure.value = 'noHome';
  } catch {
    failure.value = 'failed';
  } finally {
    busy.value = false;
  }
};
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
.compass {
  padding: 0;
  background: none;
  border: 0;
  border-radius: 50%;
  cursor: pointer;
}
circle {
  fill: rgb(11 15 22 / 0.5);
  stroke: #4a5568;
  stroke-width: 2;
}
path {
  stroke: #c4553d;
  stroke-width: 2;
}
.north {
  fill: #e6ebf3;
  stroke: none;
}
.compass:hover circle {
  stroke: #aeb7c6;
}
.message {
  max-width: 240px;
  padding: var(--s2);
  background: var(--panel);
  border: 1px solid var(--border);
}
.message p {
  margin: 0 0 var(--s1);
}
</style>
