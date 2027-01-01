<template>
  <WormholeShell section="systems" :loading="!data" :error="error" @retry="load">
    <p v-if="!found" class="empty-note">{{ $t('wormhole.system.missing', { name: system }) }}</p>
    <template v-else>
      <header class="wh-head">
        <h2>{{ systemName(found) }}</h2>
        <ClassTag v-if="!isNamedClass(found.classID)" :id="found.classID" />
        <span v-if="found.shattered" class="chip">{{ $t('wormhole.shattered') }}</span>
        <span class="muted">
          <router-link :to="{ name: 'wormhole', query: { q: found.region } }">{{
            found.region
          }}</router-link>
          ›
          <router-link :to="{ name: 'wormhole', query: { q: found.constellation } }">{{
            found.constellation
          }}</router-link>
        </span>
        <span class="wh-links">
          <router-link :to="{ name: 'map', params: { inside: found.id } }">{{
            $t('wormhole.system.openMap')
          }}</router-link>
          <a
            v-for="link in links"
            :key="link[0]"
            :href="link[1]"
            target="_blank"
            rel="noopener noreferrer"
            >{{ link[0] }}</a
          >
        </span>
      </header>

      <div class="wh-grid">
        <section>
          <h3>{{ $t('wormhole.column.statics') }}</h3>
          <div v-for="type in found.statics" :key="type.code" class="wh-static">
            <CodeLink :type="type" />
            <span class="muted">{{
              $t('wormhole.system.staticFacts', {
                hours: number(type.minutes / 60, 1),
                mass: number(type.mass / 1e6),
                jump: number(type.jump / 1e6),
              })
            }}</span>
            <span class="muted">{{ $t(`wormhole.ship.${shipSize(type.jump)}`) }}</span>
          </div>
          <template v-if="wandering.length">
            <h3>
              {{ $t('wormhole.system.wandering') }}
              <HelpHint :label="$t('help.about')">{{
                $t('wormhole.system.wanderingNote')
              }}</HelpHint>
            </h3>
            <p class="wh-codes">
              <CodeLink v-for="type in wandering" :key="type.code" :type="type" />
            </p>
          </template>
        </section>

        <section>
          <h3>
            {{ $t('wormhole.column.effect') }}
            <template v-if="found.effect">
              · {{ termName(found.effect.key) }}
              <span class="muted">{{
                $t('wormhole.system.effectLevel', { level: found.effect.level })
              }}</span>
            </template>
          </h3>
          <p v-if="!found.effect" class="muted">{{ $t('wormhole.effect.none') }}</p>
          <dl v-else class="wh-effect">
            <template v-for="row in effect" :key="row.attributeID">
              <dt>{{ attributeName(row) }}</dt>
              <dd class="num" :class="row.good ? 'good' : 'bad'">
                {{ row.percent > 0 ? '+' : '−' }}{{ number(Math.abs(row.percent), 1) }}%
              </dd>
            </template>
          </dl>
        </section>

        <SystemCelestials :key="`c${found.id}`" :system="found" />
        <SystemActivity :key="`a${found.id}`" :system-id="found.id" />
      </div>
    </template>
  </WormholeShell>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed } from 'vue';
import { isNamedClass } from '../domain/classes';
import { findSystem } from '../domain/data';
import { effectRows } from '../domain/effects';
import { shipSize } from '../domain/ships';
import ClassTag from './ClassTag.vue';
import CodeLink from './CodeLink.vue';
import SystemActivity from './SystemActivity.vue';
import SystemCelestials from './SystemCelestials.vue';
import WormholeShell from './WormholeShell.vue';
import { useWormholes } from './useWormholes';

const props = defineProps<{ system: string }>();
const { data, error, load, systemName, termName, attributeName, number } = useWormholes();

const found = computed(() => data.value && findSystem(data.value, props.system));
const wandering = computed(() => data.value?.wandering.get(found.value?.classID ?? 0) ?? []);
const effect = computed(() => effectRows(found.value?.effect?.values ?? []));
const links = computed<[string, string][]>(() => {
  const { id, name } = found.value!;
  return [
    ['zKillboard', `https://zkillboard.com/system/${id}/`],
    ['DOTLAN', `https://evemaps.dotlan.net/system/${encodeURIComponent(name.replace(/ /g, '_'))}`],
    ['Anoik.is', `https://anoik.is/systems/${encodeURIComponent(name)}`],
  ];
});
</script>

<style scoped>
.wh-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--s3) var(--s6);
}
h2,
h3,
p {
  margin: 0;
}
h3 {
  font-size: var(--t-base);
}
.wh-links {
  display: flex;
  gap: var(--s5);
  margin-left: auto;
}
.wh-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: var(--s9);
  align-items: start;
}
.wh-grid > section {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}
.wh-static,
.wh-codes {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s6);
}
.wh-hint {
  font-size: var(--t-sm);
}
.wh-effect {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: var(--s2) var(--s6);
  max-width: 420px;
  margin: 0;
}
.wh-effect dd {
  margin: 0;
  text-align: right;
}
.good {
  color: var(--ok);
}
.bad {
  color: var(--danger);
}
</style>
