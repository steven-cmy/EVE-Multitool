<template>
  <div class="filters">
    <div class="line">
      <n-input
        :value="filter.q"
        size="small"
        clearable
        class="search"
        :placeholder="$t('dungeon.filter.search')"
        :input-props="{ 'aria-label': $t('dungeon.filter.search') }"
        @update:value="(q: string) => update({ q })"
      />
      <label v-if="kinds">
        <span class="muted">{{ $t('dungeon.filter.kind') }}</span>
        <n-select
          :value="filter.kind ?? null"
          :options="kinds"
          :filter="filterByName"
          size="small"
          filterable
          clearable
          placeholder=""
          data-test="kind"
          @update:value="(kind: number | null) => update({ kind: kind ?? undefined })"
        />
      </label>
      <label>
        <span class="muted">{{ $t('dungeon.filter.faction') }}</span>
        <n-select
          :value="filter.faction ?? null"
          :options="factions"
          :filter="filterByName"
          size="small"
          filterable
          clearable
          placeholder=""
          data-test="faction"
          @update:value="(faction: number | null) => update({ faction: faction ?? undefined })"
        />
      </label>
    </div>
    <ToggleChips
      :label="levelLabel"
      :options="LEVELS.map((level) => ({ value: level as number, label: String(level) }))"
      :selected="filter.levels"
      @toggle="toggle"
    />
    <div class="line">
      <span role="status" data-test="total">{{ total }}</span>
      <n-button v-if="Object.keys(filterQuery(filter)).length" size="tiny" @click="reset">{{
        $t('dungeon.filter.reset')
      }}</n-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import { filterByName } from '@/shared/names/filterByName';
import ToggleChips from '@/shared/ui/ToggleChips.vue';
import { type DungeonFilter, filterQuery, LEVELS } from '../domain/filter';

/** 站点和任务共用的筛选；条件只存在网址里，方便分享和后退 */
const props = defineProps<{
  filter: DungeonFilter;
  /** 任务没有种类，不给 */
  kinds?: { value: number; label: string }[];
  factions: { value: number; label: string }[];
  levelLabel: string;
  total: string;
}>();
const router = useRouter();
const update = (patch: Partial<DungeonFilter>) =>
  void router.replace({ query: filterQuery({ ...props.filter, ...patch }) });
const reset = () => void router.replace({ query: {} });
const toggle = (level: number) => {
  const { levels } = props.filter;
  update({
    levels: levels.includes(level) ? levels.filter((l) => l !== level) : [...levels, level],
  });
};
</script>

<style scoped>
.filters {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--s3) var(--s4);
}
.search {
  flex: 1 1 260px;
  max-width: 420px;
}
label {
  display: flex;
  flex: 0 1 240px;
  flex-direction: column;
  gap: var(--s1);
  min-width: 180px;
  font-size: var(--t-sm);
}
</style>
