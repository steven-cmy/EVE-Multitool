<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('starbase.kicker') }}</span>
      <h1>{{ $t('starbase.title') }}</h1>
    </header>
    <div class="panel-body sb-body">
      <n-alert v-if="error" type="error" :title="$t('starbase.failed')">
        <p>{{ error }}</p>
        <n-button size="small" @click="load">{{ $t('starbase.retry') }}</n-button>
      </n-alert>
      <n-skeleton v-else-if="!data" text :repeat="6" />
      <p v-else-if="!tower" class="empty-note">{{ $t('starbase.noTowers') }}</p>
      <template v-else>
        <div class="sb-setup">
          <label class="sb-field sb-tower">
            <span>{{ $t('starbase.tower') }}</span>
            <n-select
              filterable
              :value="tower.typeID"
              :options="towerOptions"
              :filter="matches"
              @update:value="setTower"
            />
          </label>
          <div class="sb-field">
            <span>{{ $t('starbase.space.label') }}</span>
            <n-radio-group :value="plan.space" @update:value="(space: Space) => update({ space })">
              <n-radio-button v-for="space in SPACES" :key="space" :value="space">{{
                $t(`starbase.space.${space}`)
              }}</n-radio-button>
            </n-radio-group>
          </div>
          <label v-if="plan.space === 'high'" class="sb-field sb-charter">
            <span>{{ $t('starbase.charter.label') }}</span>
            <n-select
              clearable
              :value="plan.charter ?? null"
              :options="charterOptions"
              :placeholder="$t('starbase.charter.none')"
              @update:value="(charter: number | null) => update({ charter: charter ?? undefined })"
            />
          </label>
        </div>

        <div class="sb-columns">
          <section class="sb-box">
            <h2>{{ $t('starbase.structures.title') }}</h2>
            <n-select
              filterable
              :value="null"
              :options="structureOptions"
              :filter="matches"
              :placeholder="$t('starbase.structures.add')"
              @update:value="add"
            />
            <div class="sb-quick">
              <n-button
                v-for="row in hardeners"
                :key="row.typeID"
                size="small"
                @click="add(row.typeID)"
                >+ {{ nameOf(row.typeID) }}</n-button
              >
            </div>
            <StructureRows
              :rows="plan.rows"
              :data="data"
              :space="plan.space"
              :name-of="nameOf"
              @update="(rows) => update({ rows })"
            />
          </section>

          <section class="sb-box">
            <h2>{{ $t('starbase.load.title') }}</h2>
            <LoadBar
              :label="$t('starbase.load.cpu')"
              :used="used.cpu"
              :total="tower.cpu"
              unit="tf"
            />
            <LoadBar
              :label="$t('starbase.load.power')"
              :used="used.power"
              :total="tower.power"
              unit="MW"
            />
            <h2>{{ $t('starbase.resist.title') }}</h2>
            <TypeBars
              :fills="resists"
              :labels="resists.map((value) => `${number(value * 100, 1)}%`)"
            />
            <dl class="sb-facts">
              <dt>{{ $t('starbase.resist.shield') }}</dt>
              <dd class="num">{{ number(tower.shield) }} HP</dd>
              <dt>{{ $t('starbase.resist.ehp') }}</dt>
              <dd class="num">{{ number(uniformEhp(tower.shield, resists)) }} HP</dd>
              <dt>{{ $t('starbase.resist.armor') }}</dt>
              <dd class="num">{{ number(tower.armor) }} HP</dd>
              <dt>{{ $t('starbase.resist.hull') }}</dt>
              <dd class="num">{{ number(tower.hull) }} HP</dd>
            </dl>
          </section>
        </div>

        <WeaponCard
          class="sb-box"
          :tower="tower"
          :rows="plan.rows"
          :data="data"
          :name-of="nameOf"
          :matches="matches"
          @change="patchRow"
        />

        <div v-if="fuel && strontium" class="sb-columns">
          <FuelCard
            class="sb-box"
            :title="$t('starbase.fuel.title')"
            :type-id="tower.fuel.typeID"
            :name="nameOf(tower.fuel.typeID)"
            :stats="fuel"
            :bay="tower.fuelBay"
            unit="day"
            @amount="(value) => update({ fuel: value })"
          >
            <p v-if="charter" class="sb-charter-need">
              {{ $t('starbase.charter.need') }}
              <TypeLabel :type-id="charter.typeID" :name="nameOf(charter.typeID)" />
              <span class="num">× {{ number(fuel.charters) }}</span>
            </p>
            <p v-else-if="plan.space === 'high'" class="muted sb-small">
              {{ $t('starbase.charter.hint') }}
            </p>
          </FuelCard>
          <FuelCard
            class="sb-box"
            :title="$t('starbase.strontium.title')"
            :type-id="tower.strontium.typeID"
            :name="nameOf(tower.strontium.typeID)"
            :stats="strontium"
            :bay="tower.strontiumBay"
            unit="hour"
            @amount="(value) => update({ strontium: value })"
          >
            <p class="muted sb-small">
              {{ $t('help.about') }}
              <HelpHint :label="$t('help.about')">{{ $t('starbase.strontium.note') }}</HelpHint>
            </p>
          </FuelCard>
        </div>

        <section class="sb-notes">
          <h2>
            {{ $t('starbase.notes.title') }}
            <HelpHint :label="$t('help.calc')"
              ><ul>
                <li>
                  {{ $t('starbase.notes.sovereignty') }}
                  <a
                    href="https://www.eveonline.com/news/view/patch-notes-version-22-01"
                    target="_blank"
                    rel="noopener noreferrer"
                    >{{ $t('starbase.notes.patch') }}</a
                  >
                </li>
                <li>{{ $t('starbase.notes.stacking') }}</li>
                <li>{{ $t('starbase.notes.weapons') }}</li>
                <li>{{ $t('starbase.notes.cycle') }}</li>
                <li>{{ $t('starbase.notes.reinforced') }}</li>
                <li>
                  {{
                    $t('starbase.notes.list', {
                      bridge: nameOf(JUMP_BRIDGE),
                      jammer: nameOf(SYSTEM_JAMMER),
                    })
                  }}
                </li>
              </ul></HelpHint
            >
          </h2>
          <p class="muted sb-small">{{ $t('starbase.notes.short') }}</p>
        </section>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref } from 'vue';
import type { SelectOption } from 'naive-ui';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { filterByName } from '@/shared/names/filterByName';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import {
  addRow,
  cleanPlan,
  parsePlan,
  planQuery,
  SPACES,
  type PlanRow,
  type Space,
  type StarbasePlan,
} from '../domain/plan';
import { readSavedPlan, savePlan } from '../domain/saved';
import {
  charterOf,
  fuelStats,
  loadOf,
  shieldResists,
  strontiumStats,
  uniformEhp,
} from '../domain/stats';
import FuelCard from './FuelCard.vue';
import LoadBar from './LoadBar.vue';
import StructureRows from './StructureRows.vue';
import TypeBars from './TypeBars.vue';
import { useStarbase } from './useStarbase';
import WeaponCard from './WeaponCard.vue';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const { data, error, load, groupName, number } = useStarbase();
const { nameOf, rowOf } = useTypeNames();

/** 说明里举例用的两种建筑 */
const JUMP_BRIDGE = 27897;
const SYSTEM_JAMMER = 27674;

/** 配置存在网址里；网址没带参数时接着用上次的 */
const saved = ref(readSavedPlan());
const plan = computed<StarbasePlan>(() => {
  const raw = Object.keys(route.query).length ? parsePlan(route.query) : saved.value;
  return data.value ? cleanPlan(raw, data.value) : raw;
});
const update = (patch: Partial<StarbasePlan>) => {
  const next = { ...plan.value, ...patch };
  saved.value = next;
  savePlan(next);
  void router.replace({ query: planQuery(next) });
};

const tower = computed(() => data.value?.towerByID.get(plan.value.tower));
// 各种控制塔的燃料舱和消耗不同，换塔后数量回到装满
const setTower = (typeID: number) =>
  update({ tower: typeID, fuel: undefined, strontium: undefined });
const add = (typeID: number | null) => {
  if (typeID !== null) update({ rows: addRow(plan.value.rows, typeID) });
};

const patchRow = (typeID: number, patch: Partial<PlanRow>) =>
  update({
    rows: plan.value.rows.map((row) => (row.typeID === typeID ? { ...row, ...patch } : row)),
  });

const used = computed(() =>
  data.value ? loadOf(plan.value.rows, data.value) : { cpu: 0, power: 0 },
);
const resists = computed(() =>
  data.value && tower.value ? shieldResists(tower.value, plan.value.rows, data.value) : [],
);
const charter = computed(() => tower.value && charterOf(tower.value, plan.value));
const fuel = computed(
  () =>
    data.value && tower.value && fuelStats(tower.value, charter.value, data.value, plan.value.fuel),
);
const strontium = computed(
  () => data.value && tower.value && strontiumStats(tower.value, data.value, plan.value.strontium),
);

const hardeners = computed(() => data.value?.structures.filter((row) => row.resonance) ?? []);

const option = (typeID: number): SelectOption => ({ value: typeID, label: nameOf(typeID) });
/** 界面语言和英文名都能搜；分组标题没有数字值，不参与匹配 */
const matches = (pattern: string, item: SelectOption): boolean => {
  if (typeof item.value !== 'number') return false;
  if (filterByName(pattern, item)) return true;
  const text = `${String(item.label)} ${rowOf(item.value)?.[1] ?? ''}`.toLowerCase();
  return text.includes(pattern.trim().toLowerCase());
};
const towerOptions = computed(() =>
  [3, 2, 1].map((size) => ({
    type: 'group' as const,
    key: `size-${size}`,
    label: t(`starbase.size.${size}`),
    children: (data.value?.towers ?? [])
      .filter((row) => row.size === size)
      .map((row) => option(row.typeID)),
  })),
);
const structureOptions = computed(() =>
  Object.keys(data.value?.groups ?? {}).map((id) => ({
    type: 'group' as const,
    key: `group-${id}`,
    label: groupName(Number(id)),
    children: (data.value?.structures ?? [])
      .filter((row) => row.groupID === Number(id))
      .map((row) => option(row.typeID)),
  })),
);
const charterOptions = computed(() => tower.value?.charters.map((row) => option(row.typeID)) ?? []);
</script>

<style scoped>
.sb-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
}
.sb-setup {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s5);
}
.sb-field {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
}
.sb-tower,
.sb-charter {
  flex: 1 1 240px;
  max-width: 380px;
}
.sb-columns {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
  gap: var(--s6);
}
.sb-box {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
  padding: var(--s5);
  background: var(--panel-sub);
  border: 1px solid var(--line);
}
.sb-box h2,
.sb-notes h2 {
  margin: 0;
  font-size: var(--t-md);
}
.sb-quick {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
}
.sb-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s5);
  margin: 0;
}
.sb-facts dt {
  color: var(--muted);
}
.sb-facts dd {
  margin: 0;
}
.sb-charter-need {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--s3);
}
.sb-small,
.sb-notes ul {
  font-size: var(--t-sm);
}
.sb-notes ul {
  margin: var(--s3) 0 0;
  padding-left: 1.2em;
  color: var(--muted);
}
</style>
