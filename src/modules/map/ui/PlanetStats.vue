<template>
  <div>
    <h3>{{ $t('map.planets.title') }}</h3>
    <p v-if="failed" role="alert" class="muted">{{ $t('map.planets.failed') }}</p>
    <p v-else-if="rows && !rows.length" class="muted">{{ $t('map.planets.none') }}</p>
    <template v-else-if="rows">
      <ul class="planets">
        <li v-for="row in rows" :key="row.typeID">
          <TypeLabel :type-id="row.typeID" :name="row.name" />
          <span class="num">× {{ row.count }}</span>
        </li>
      </ul>
      <router-link
        v-if="colonizable"
        :to="{ name: 'pi', query: { tab: 'planet', system: systemId } }"
        >{{ $t('map.planets.openPi') }}</router-link
      >
      <p v-else class="muted">{{ $t('map.planets.noColony') }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { pickLocale } from '@/core/sde/locale';
import { getType } from '@/core/sde/queries';
import { loadSystemPlanetRows } from '@/core/sde/systemPlanets';
import { planetKeyOfTypeID } from '@/modules/pi';
import TypeLabel from '@/shared/type/TypeLabel.vue';

/** 一个星系的行星按类型统计；不能殖民的（破碎、焦化）也列出来 */
const props = defineProps<{ systemId: number; lang: string }>();

const rows = shallowRef<{ typeID: number; name: string; count: number }[]>();
const failed = ref(false);
const colonizable = computed(() => rows.value?.some((row) => planetKeyOfTypeID(row.typeID)));

let latest = 0;
watch(
  () => [props.systemId, props.lang] as const,
  async ([id, lang]) => {
    const ticket = ++latest;
    failed.value = false;
    try {
      const [, ...pairs] = (await loadSystemPlanetRows()).find((row) => row[0] === id) ?? [];
      const next = [];
      for (let i = 0; i + 1 < pairs.length; i += 2) {
        next.push({ typeID: pairs[i]!, name: String(pairs[i]), count: pairs[i + 1]! });
      }
      const named = await Promise.all(
        next.map(async (row) => {
          const type = await getType(row.typeID).catch(() => undefined);
          return { ...row, name: pickLocale(type?.name, lang) || row.name };
        }),
      );
      if (ticket === latest) rows.value = named.sort((a, b) => b.count - a.count);
    } catch {
      if (ticket === latest) failed.value = true;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.planets {
  list-style: none;
  padding: 0;
  margin: 0 0 var(--s2);
}
.planets li {
  display: flex;
  justify-content: space-between;
  gap: var(--s2);
  padding: 2px 0;
}
.muted {
  color: var(--muted);
}
</style>
