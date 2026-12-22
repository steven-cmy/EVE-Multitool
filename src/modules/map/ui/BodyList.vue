<template>
  <div class="body-list">
    <n-input
      v-model:value="query"
      size="small"
      clearable
      :placeholder="$t('map.local.filter')"
      :aria-label="$t('map.local.filter')"
    />
    <p class="muted">{{ $t('map.local.distanceFrom', { name: reference?.name ?? '—' }) }}</p>
    <p v-if="!rows.length" class="muted">{{ $t('map.local.noMatch') }}</p>
    <ul v-else>
      <li v-for="row in rows" :key="row.body.id">
        <button
          type="button"
          :class="{ active: row.body.id === selected }"
          :aria-pressed="row.body.id === selected"
          @click="emit('select', row.body.id)"
        >
          <span class="kind muted">{{ $t(`map.local.kind.${row.body.kind}`) }}</span>
          <span class="name">{{ row.body.name }}</span>
          <span class="num muted">{{ row.far }}</span>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { distance, formatDistance } from '../domain/orbit';
import type { SystemBody } from '../domain/systemBodies';

/** 实体列表：按到参照点的距离排，也是不用画布时选实体的入口 */
const props = defineProps<{
  bodies: readonly SystemBody[];
  reference?: SystemBody;
  selected?: number;
}>();
const emit = defineEmits<{ select: [id: number] }>();
const { locale } = useI18n();
const query = ref('');

const rows = computed(() => {
  const text = query.value.trim().toLowerCase();
  const from = props.reference?.position ?? [0, 0, 0];
  return props.bodies
    .filter(
      (body) =>
        !text ||
        body.name.toLowerCase().includes(text) ||
        body.typeName.toLowerCase().includes(text),
    )
    .map((body) => ({ body, meters: distance(body.position, from) }))
    .sort((a, b) => a.meters - b.meters)
    .map(({ body, meters }) => ({ body, far: formatDistance(meters, locale.value) }));
});
</script>

<style scoped>
.body-list {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.body-list p,
.body-list ul {
  margin: 0;
  padding: 0;
}
.body-list ul {
  list-style: none;
}
.body-list button {
  display: flex;
  gap: var(--s2);
  width: 100%;
  align-items: baseline;
  padding: var(--s1) var(--s2);
  background: none;
  border: 0;
  border-top: 1px solid var(--border);
  color: inherit;
  cursor: pointer;
  text-align: left;
}
.body-list button:hover,
.body-list button.active {
  background: var(--panel-2);
}
.kind {
  flex: 0 0 5.5em;
  font-size: var(--t-sm);
}
.name {
  flex: 1;
  min-width: 0;
}
.num {
  white-space: nowrap;
}
.muted {
  color: var(--muted);
}
</style>
