<template>
  <dl class="wh-facts">
    <dt>{{ $t('wormhole.type.target') }}</dt>
    <dd>
      <template v-if="type.target">
        <ClassTag :id="type.target" />
        <span v-if="type.targetSystem"> ({{ type.targetSystem }})</span>
      </template>
      <template v-else>{{ $t('wormhole.type.k162') }}</template>
    </dd>
    <template v-if="type.origins.length">
      <dt>{{ $t('wormhole.type.origins') }}</dt>
      <dd class="wh-origins"><ClassTag v-for="id in type.origins" :key="id" :id="id" /></dd>
    </template>
    <template v-if="type.mass">
      <dt>{{ $t('wormhole.type.lifetime') }}</dt>
      <dd>{{ $t('wormhole.type.hours', { hours: number(type.minutes / 60, 1) }) }}</dd>
      <dt>{{ $t('wormhole.type.jump') }}</dt>
      <dd>
        <span class="num">{{ number(type.jump) }} kg</span>
        <span class="muted"> · {{ $t(`wormhole.ship.${shipSize(type.jump)}`) }}</span>
      </dd>
      <dt>{{ $t('wormhole.type.mass') }}</dt>
      <dd class="num">{{ number(type.mass) }} kg</dd>
      <template v-if="type.regen">
        <dt>{{ $t('wormhole.type.regen') }}</dt>
        <dd class="num">{{ number(type.regen) }} kg</dd>
      </template>
    </template>
  </dl>
</template>

<script setup lang="ts">
import type { WormholeType } from '../domain/data';
import { shipSize } from '../domain/ships';
import ClassTag from './ClassTag.vue';
import { useWormholes } from './useWormholes';

defineProps<{ type: WormholeType }>();
const { number } = useWormholes();
</script>

<style scoped>
.wh-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s2) var(--s6);
  margin: 0;
}
.wh-facts dt {
  color: var(--muted);
}
.wh-facts dd {
  margin: 0;
}
.wh-origins {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s5);
}
</style>
