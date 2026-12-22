<template>
  <WormholeShell section="types" :loading="!data" :error="error" @retry="load">
    <p class="muted wh-hint">{{ $t('wormhole.matrix.hint') }}</p>
    <div class="wh-scroll" tabindex="0" role="region" :aria-label="$t('wormhole.nav.types')">
      <table class="wh-matrix">
        <thead>
          <tr>
            <th scope="col">{{ $t('wormhole.matrix.corner') }}</th>
            <th v-for="group in SPACES" :key="group[0]" scope="col">
              <SpaceName :ids="group" />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="origin in SPACES" :key="origin[0]">
            <th scope="row"><SpaceName :ids="origin" /></th>
            <td v-for="target in SPACES" :key="target[0]">
              <CodeLink
                v-for="type in cell(origin, target)"
                :key="type.code"
                :type="type"
                hide-target
              />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="unknown.length" class="wh-unknown">
      <span class="muted">{{ $t('wormhole.matrix.unknown') }}</span>
      <CodeLink v-for="type in unknown" :key="type.code" :type="type" />
    </p>
  </WormholeShell>
</template>

<script setup lang="ts">
import { computed, h, type FunctionalComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { HIGH, LOW, NULL, POCHVEN, THERA } from '../domain/classes';
import type { WormholeType } from '../domain/data';
import ClassTag from './ClassTag.vue';
import CodeLink from './CodeLink.vue';
import WormholeShell from './WormholeShell.vue';
import { useWormholes } from './useWormholes';

const { t } = useI18n();
const { data, error, load } = useWormholes();

/** 五个漂流者洞的来源完全相同，合成一行 / 一列 */
const DRIFTER = [14, 15, 16, 17, 18];
const SPACES = [
  ...[1, 2, 3, 4, 5, 6, HIGH, LOW, NULL, 13, THERA].map((id) => [id]),
  DRIFTER,
  [POCHVEN],
];

const SpaceName: FunctionalComponent<{ ids: number[] }> = ({ ids }) =>
  ids.length > 1 ? h('span', t('wormhole.space.drifter')) : h(ClassTag, { id: ids[0]! });
SpaceName.props = ['ids'];

const cell = (origin: number[], target: number[]): WormholeType[] =>
  (data.value?.types ?? []).filter(
    (type) => target.includes(type.target ?? 0) && type.origins.some((id) => origin.includes(id)),
  );
const unknown = computed(() => (data.value?.types ?? []).filter((type) => !type.origins.length));
</script>

<style scoped>
.wh-hint {
  margin: 0;
  font-size: var(--t-sm);
}
.wh-scroll {
  overflow-x: auto;
}
.wh-matrix {
  border-collapse: collapse;
}
.wh-matrix th,
.wh-matrix td {
  padding: var(--s2) var(--s4);
  text-align: left;
  vertical-align: top;
  white-space: nowrap;
  border: 1px solid var(--line-soft);
}
.wh-matrix th {
  background: var(--panel-2);
}
.wh-matrix td :deep(.wh-code) {
  display: flex;
}
.wh-unknown {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s5);
  margin: 0;
}
</style>
