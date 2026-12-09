<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('br.kicker') }}</span>
      <h1>{{ $t('br.title') }}</h1>
    </header>

    <div class="panel-body br-body">
      <p class="br-note">{{ $t('br.intro') }}</p>

      <div class="br-input">
        <n-radio-group v-model:value="mode" size="small" name="br-mode">
          <n-radio-button value="kill">{{ $t('br.input.mode.kill') }}</n-radio-button>
          <n-radio-button value="system">{{ $t('br.input.mode.system') }}</n-radio-button>
        </n-radio-group>

        <div class="br-row">
          <label v-if="mode === 'kill'" class="br-field br-grow">
            <span>{{ $t('br.input.kill') }}</span>
            <n-input
              v-model:value="killText"
              :placeholder="$t('br.input.killHint')"
              clearable
              @keyup.enter="run"
            />
          </label>
          <template v-else>
            <label class="br-field br-grow">
              <span>{{ $t('br.input.system') }}</span>
              <n-select
                v-model:value="systemID"
                filterable
                remote
                clearable
                :loading="systemLoading"
                :options="systemOptions"
                :placeholder="$t('br.input.systemHint')"
                :clear-filter-after-select="false"
                @search="onSystemSearch"
              />
            </label>
            <label class="br-field">
              <span>{{ $t('br.input.time') }}</span>
              <n-input
                v-model:value="timeText"
                :placeholder="$t('br.input.timeHint')"
                @keyup.enter="run"
              />
            </label>
          </template>
          <n-button type="primary" :loading="loading" @click="run">
            {{ loading ? $t('br.input.running') : $t('br.input.run') }}
          </n-button>
        </div>
        <p v-if="error" class="br-error" role="alert">{{ error }}</p>
        <p v-else-if="loading" class="br-note">{{ $t('br.status.loading') }}</p>
      </div>

      <template v-if="result">
        <p class="br-note">
          {{
            $t('br.results.window', {
              from: formatUtc(result.fromMs),
              to: formatUtc(result.toMs),
              system: systemName(searchedSystem),
            })
          }}
          <template v-if="result.isolated.length">
            {{ $t('br.results.isolated', { count: result.isolated.length }) }}
          </template>
        </p>
        <p v-if="!units.length" class="br-note">{{ $t('br.results.none') }}</p>

        <div v-else class="br-layout">
          <aside class="br-list" :aria-label="$t('br.results.title')">
            <h2>{{ $t('br.results.title') }}</h2>
            <button
              v-for="entry in units"
              :key="entry.unit.id"
              type="button"
              class="br-item"
              :class="{ 'is-active': entry.unit.id === selectedId }"
              @click="selectedId = entry.unit.id"
            >
              <span class="num">{{ formatUtc(Date.parse(entry.unit.startedAt)) }}</span>
              <span>{{ systemName(entry.unit.systems[0]) }}</span>
              <span class="br-muted">
                {{
                  $t('br.results.item', {
                    kills: entry.unit.kills.length,
                    isk: formatCompactPrice(entry.analysis.iskTotal),
                  })
                }}
              </span>
            </button>
          </aside>

          <div v-if="current" class="br-detail">
            <h2>
              {{
                $t('br.detail.span', {
                  start: formatUtc(Date.parse(current.unit.startedAt)),
                  end: formatUtc(Date.parse(current.unit.endedAt)),
                  system: systemName(current.unit.systems[0]),
                })
              }}
            </h2>
            <p class="br-note">
              {{
                $t('br.detail.summary', {
                  kills: current.unit.kills.length,
                  isk: formatCompactPrice(current.analysis.iskTotal),
                  points: current.analysis.pointsTotal,
                })
              }}
            </p>

            <div class="br-scroll">
              <table class="br-table">
                <thead>
                  <tr>
                    <th>{{ $t('br.detail.sideColumn') }}</th>
                    <th class="num">{{ $t('br.cols.pilots') }}</th>
                    <th class="num">{{ $t('br.cols.kills') }}</th>
                    <th class="num">{{ $t('br.cols.losses') }}</th>
                    <th class="num">{{ $t('br.cols.iskKilled') }}</th>
                    <th class="num">{{ $t('br.cols.iskLost') }}</th>
                    <th class="num">{{ $t('br.cols.efficiency') }}</th>
                    <th class="num">{{ $t('br.cols.points') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in rows" :key="row.id">
                    <td>
                      <strong>{{ row.label }}</strong>
                      <div class="br-parties">{{ row.parties }}</div>
                    </td>
                    <td class="num">{{ row.stats.pilots }}</td>
                    <td class="num">{{ row.stats.kills }}</td>
                    <td class="num">{{ row.stats.losses }}</td>
                    <td class="num">{{ formatCompactPrice(row.stats.iskKilled) }}</td>
                    <td class="num">{{ formatCompactPrice(row.stats.iskLost) }}</td>
                    <td class="num">{{ percent(row.stats.efficiency) }}</td>
                    <td class="num">
                      {{ Math.round(row.stats.pointsEarned) }}
                      <span class="br-muted">/ {{ Math.round(row.stats.pointsLost) }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <h3>{{ $t('br.detail.ships') }}</h3>
            <div class="br-ships">
              <div v-for="row in rows" :key="row.id" class="br-ship-card">
                <strong>{{ row.label }}</strong>
                <ul>
                  <li v-for="ship in row.ships" :key="ship.typeID">
                    <span>{{ shipName(ship.typeID) }}</span>
                    <span class="num br-muted">
                      {{ $t('br.detail.shipLine', { flown: ship.flown, lost: ship.lost }) }}
                    </span>
                  </li>
                </ul>
                <p v-if="row.stats.capsulesLost" class="br-muted">
                  {{ $t('br.detail.pods', { count: row.stats.capsulesLost }) }}
                </p>
              </div>
            </div>
            <p class="br-note">{{ $t('br.note') }}</p>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { resolveEntityNames } from '@/api/esi/entityNames';
import {
  getSystemRow,
  searchSystems,
  systemRowName,
  type SdeSystemSearchRow,
} from '@/api/industry';
import { getType, pickLocale } from '@/api/sde';
import { zkillClient } from '@/api/zkill';
import { formatCompactPrice } from '@/components/Price/format';
import { useLanguageStore } from '@/stores/LanguageStore';
import { analyzeKills, entityIdsOf, unitOfEngagement, type BattleUnit } from '@/tools/br/analysis';
import {
  discoverEngagements,
  parseKillInput,
  parseUtcTime,
  type DiscoverResult,
} from '@/tools/br/discover';
import { OTHER_SIDE } from '@/tools/br/sides';
import type { SideStats } from '@/tools/br/stats';

const i18n = useI18n();
const route = useRoute();
const router = useRouter();
const langStore = useLanguageStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

const mode = ref<'kill' | 'system'>('kill');
const killText = ref('');
const systemID = ref<number | null>(null);
const timeText = ref('');
const loading = ref(false);
const error = ref('');

const result = ref<DiscoverResult | null>(null);
const searchedSystem = ref(0);
const selectedId = ref<number | undefined>();
const entityNames = ref(new Map<number, string>());
const systemRows = ref(new Map<number, SdeSystemSearchRow>());
const shipNames = ref(new Map<number, string>());

const formatUtc = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

const systemName = (id: number | undefined): string => {
  const row = id ? systemRows.value.get(id) : undefined;
  return row ? systemRowName(row, lang.value) : String(id ?? '');
};
const shipName = (id: number): string => shipNames.value.get(id) ?? String(id);
const partyName = (key: string): string => {
  const id = Number(key.slice(2));
  return entityNames.value.get(id) ?? key.slice(2);
};

// 星系搜索
const systemSearchRows = ref<SdeSystemSearchRow[]>([]);
const systemLoading = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
const onSystemSearch = (query: string) => {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    if (!query.trim()) return;
    systemLoading.value = true;
    try {
      systemSearchRows.value = await searchSystems(query.trim());
    } finally {
      systemLoading.value = false;
    }
  }, 200);
};
const systemOptions = computed(() => {
  const chosen = systemID.value ? systemRows.value.get(systemID.value) : undefined;
  const list = [...systemSearchRows.value];
  if (chosen && !list.some((row) => row[0] === chosen[0])) list.unshift(chosen);
  return list.map((row) => ({
    value: row[0],
    label: `${systemRowName(row, lang.value)} (${row[4].toFixed(2)})`,
  }));
});

const units = computed(() =>
  (result.value?.engagements ?? []).map((engagement) => {
    const unit = unitOfEngagement(engagement);
    return { unit, analysis: analyzeKills(unit.kills) };
  }),
);
const current = computed(() => units.value.find((entry) => entry.unit.id === selectedId.value));

interface Row {
  id: string;
  label: string;
  parties: string;
  stats: SideStats;
  ships: { typeID: number; flown: number; lost: number }[];
}

const MAX_PARTIES = 5;
const rows = computed<Row[]>(() => {
  const entry = current.value;
  if (!entry) return [];
  const { analysis } = entry;
  const ids = [...analysis.sides.map((side) => side.id), OTHER_SIDE];
  return ids.flatMap((id, index) => {
    const stats = analysis.stats.get(id);
    if (!stats) return [];
    const parties =
      id === OTHER_SIDE
        ? analysis.other
        : (analysis.sides.find((side) => side.id === id)?.parties ?? []);
    const shown = parties.slice(0, MAX_PARTIES).map(partyName).join(', ');
    return [
      {
        id,
        label:
          id === OTHER_SIDE
            ? i18n.t('br.detail.other')
            : i18n.t('br.detail.side', { n: index + 1 }),
        parties: parties.length > MAX_PARTIES ? `${shown} +${parties.length - MAX_PARTIES}` : shown,
        stats,
        ships: [...stats.ships.entries()]
          .map(([typeID, usage]) => ({ typeID, ...usage }))
          .sort((a, b) => b.flown + b.lost - (a.flown + a.lost) || a.typeID - b.typeID)
          .slice(0, 8),
      },
    ];
  });
});

const loadLabels = async (unitKills: BattleUnit['kills'], systems: number[]) => {
  const ids = entityIdsOf(unitKills);
  const [names, rowsList] = await Promise.all([
    resolveEntityNames(ids),
    Promise.all(systems.map((id) => getSystemRow(id).catch(() => undefined))),
  ]);
  entityNames.value = new Map([...entityNames.value, ...names]);
  for (const row of rowsList) {
    if (row) systemRows.value.set(row[0], row);
  }
  systemRows.value = new Map(systemRows.value);
};

watch(
  current,
  async (entry) => {
    if (!entry) return;
    const typeIDs = new Set<number>();
    for (const stats of entry.analysis.stats.values()) {
      for (const id of stats.ships.keys()) typeIDs.add(id);
    }
    const missing = [...typeIDs].filter((id) => !shipNames.value.has(id));
    const types = await Promise.all(missing.map((id) => getType(id).catch(() => undefined)));
    const next = new Map(shipNames.value);
    for (const type of types) {
      if (type) next.set(type.typeID, pickLocale(type.name, lang.value));
    }
    shipNames.value = next;
  },
  { immediate: true },
);

const run = async () => {
  error.value = '';
  let target: { systemID: number; atMs: number; focusKillID?: number };
  let query: Record<string, string>;
  try {
    if (mode.value === 'kill') {
      const killID = parseKillInput(killText.value);
      if (!killID) {
        error.value = i18n.t('br.errors.badKill');
        return;
      }
      loading.value = true;
      const [kill] = await zkillClient.getKillmails({ entity: { type: 'killID', id: killID } });
      if (!kill) {
        error.value = i18n.t('br.errors.notFound');
        loading.value = false;
        return;
      }
      target = { systemID: kill.solarSystemID, atMs: Date.parse(kill.time), focusKillID: killID };
      query = { kill: String(killID) };
    } else {
      const atMs = parseUtcTime(timeText.value);
      if (!systemID.value) {
        error.value = i18n.t('br.errors.noSystem');
        return;
      }
      if (atMs === undefined) {
        error.value = i18n.t('br.errors.badTime');
        return;
      }
      loading.value = true;
      target = { systemID: systemID.value, atMs };
      query = { system: String(systemID.value), time: timeText.value.trim() };
    }
    const found = await discoverEngagements(zkillClient, target);
    result.value = found;
    searchedSystem.value = target.systemID;
    selectedId.value = found.selectedID;
    await loadLabels(found.kills, [target.systemID]);
    router.replace({ query }).catch(() => undefined);
  } catch (caught) {
    error.value = i18n.t('br.errors.failed', { message: (caught as Error).message });
  } finally {
    loading.value = false;
  }
};

onMounted(async () => {
  const { kill, system, time } = route.query;
  if (typeof kill === 'string') {
    mode.value = 'kill';
    killText.value = kill;
    await run();
  } else if (typeof system === 'string' && typeof time === 'string') {
    mode.value = 'system';
    const id = Number(system);
    if (Number.isInteger(id) && id > 0) {
      const row = await getSystemRow(id).catch(() => undefined);
      if (row) {
        systemRows.value.set(id, row);
        systemRows.value = new Map(systemRows.value);
        systemSearchRows.value = [row];
      }
      systemID.value = id;
      timeText.value = time;
      await run();
    }
  }
});
</script>

<style scoped>
.br-body {
  display: flex;
  flex-direction: column;
  gap: var(--s6);
  min-width: 0;
}
.br-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
.br-error {
  margin: 0;
  color: var(--bad, #e06c6c);
  font-size: var(--t-sm);
}
.br-input {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
}
.br-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  align-items: flex-end;
}
.br-field {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  font-size: var(--t-sm);
  color: var(--muted);
  min-width: 200px;
}
.br-grow {
  flex: 1 1 320px;
}
.br-layout {
  display: grid;
  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
  gap: var(--s7);
  align-items: start;
}
@media (max-width: 800px) {
  .br-layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
.br-list {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.br-list h2,
.br-detail h2,
.br-detail h3 {
  margin: 0;
  font-size: var(--t-md, 1rem);
}
.br-item {
  display: flex;
  flex-direction: column;
  gap: var(--s1);
  text-align: left;
  padding: var(--s4);
  color: inherit;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  cursor: pointer;
  font: inherit;
}
.br-item.is-active {
  border-color: var(--accent);
  background: var(--panel-2);
}
.br-muted {
  color: var(--muted);
}
.br-detail {
  display: flex;
  flex-direction: column;
  gap: var(--s5);
  min-width: 0;
}
.br-scroll {
  overflow-x: auto;
}
.br-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-sm);
}
.br-table th,
.br-table td {
  padding: var(--s3) var(--s4);
  border-bottom: 1px solid var(--line);
  text-align: left;
  vertical-align: top;
}
.br-table .num {
  text-align: right;
  white-space: nowrap;
}
.br-parties {
  color: var(--muted);
  font-size: var(--t-xs);
}
.br-ships {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: var(--s5);
}
.br-ship-card {
  padding: var(--s4);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.br-ship-card ul {
  list-style: none;
  margin: var(--s3) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  font-size: var(--t-sm);
}
.br-ship-card li {
  display: flex;
  justify-content: space-between;
  gap: var(--s4);
}
</style>
