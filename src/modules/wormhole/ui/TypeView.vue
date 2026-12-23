<template>
  <WormholeShell section="types" :loading="!data" :error="error" @retry="load">
    <p v-if="!type" class="empty-note">{{ $t('wormhole.type.missing', { code }) }}</p>
    <template v-else>
      <h2 class="mono">{{ type.code }}</h2>
      <TypeFacts :type="type" />
      <p v-if="type.mass" class="muted wh-hint">{{ $t('wormhole.type.massNote') }}</p>
      <p v-if="staticIn">
        <router-link :to="{ name: 'wormhole', query: { q: type.code } }">{{
          $t('wormhole.type.staticIn', { count: staticIn })
        }}</router-link>
      </p>
      <p v-else-if="type.target" class="muted">{{ $t('wormhole.type.wandering') }}</p>
      <p>
        <router-link :to="{ name: 'types-showinfo', params: { typeid: type.typeID } }">{{
          $t('wormhole.type.item')
        }}</router-link>
      </p>
    </template>
  </WormholeShell>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import TypeFacts from './TypeFacts.vue';
import WormholeShell from './WormholeShell.vue';
import { useWormholes } from './useWormholes';

const props = defineProps<{ code: string }>();
const { data, error, load } = useWormholes();

const type = computed(() => data.value?.byCode.get(props.code.toUpperCase()));
const staticIn = computed(
  () => data.value?.systems.filter((system) => system.statics.includes(type.value!)).length ?? 0,
);
</script>

<style scoped>
h2,
p {
  margin: 0;
}
.wh-hint {
  font-size: var(--t-sm);
}
</style>
