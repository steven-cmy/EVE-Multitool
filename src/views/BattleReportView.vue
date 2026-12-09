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
        <div class="br-levels">
          <n-radio-group v-model:value="level" size="small" name="br-level">
            <n-radio-button value="engagement">{{ $t('br.level.engagement') }}</n-radio-button>
            <n-radio-button value="battle" :disabled="!seedEngagementId">
              {{ $t('br.level.battle') }}
            </n-radio-button>
            <n-radio-button value="operation" :disabled="!seedEngagementId">
              {{ $t('br.level.operation') }}
            </n-radio-button>
          </n-radio-group>
          <label v-if="level === 'operation' && seedSides.length" class="br-our">
            <span>{{ $t('br.level.ourSide') }}</span>
            <select v-model="ourSideId">
              <option v-for="side in seedSides" :key="side.id" :value="side.id">
                {{ side.label }}
              </option>
            </select>
          </label>
          <span class="br-note">{{ $t('br.level.hint') }}</span>
        </div>
        <p v-if="expanding" class="br-note">{{ $t('br.status.tracking') }}</p>
        <p v-if="expandError" class="br-error" role="alert">{{ expandError }}</p>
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
        <p v-if="!units.length && !expanding" class="br-note">{{ $t('br.results.none') }}</p>

        <div v-else-if="units.length" class="br-layout">
          <aside class="br-list" :aria-label="$t('br.results.title')">
            <h2>{{ $t(`br.level.${level}`) }}</h2>
            <button
              v-for="entry in units"
              :key="entry.unit.id"
              type="button"
              class="br-item"
              :class="{ 'is-active': entry.unit.id === selectedId }"
              @click="selectedId = entry.unit.id"
            >
              <span class="num">{{ formatUtc(Date.parse(entry.unit.startedAt)) }}</span>
              <span>{{ systemList(entry.unit.systems) }}</span>
              <span class="br-muted">
                {{
                  $t('br.results.item', {
                    kills: entry.unit.kills.length,
                    isk: formatCompactPrice(entry.isk),
                  })
                }}
              </span>
            </button>
          </aside>

          <div v-if="current" class="br-detail">
            <div class="br-share">
              <n-button size="small" :loading="sharing" @click="copyShare">
                {{ $t('br.share.copy') }}
              </n-button>
              <span v-if="shareStatus" class="br-note" role="status">{{ shareStatus }}</span>
            </div>
            <h2>
              {{
                $t('br.detail.span', {
                  start: formatUtc(Date.parse(current.unit.startedAt)),
                  end: formatUtc(Date.parse(current.unit.endedAt)),
                  system: systemList(current.unit.systems),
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
                      <details v-if="row.partyKeys.length" class="br-move">
                        <summary>{{ $t('br.detail.parties') }}</summary>
                        <ul>
                          <li v-for="key in row.partyKeys" :key="key">
                            <span>{{ partyName(key) }}</span>
                            <select
                              :value="row.id"
                              :aria-label="$t('br.detail.moveTo')"
                              @change="moveParty(key, ($event.target as HTMLSelectElement).value)"
                            >
                              <option v-for="side in sideOptions" :key="side.id" :value="side.id">
                                {{ side.label }}
                              </option>
                            </select>
                          </li>
                        </ul>
                      </details>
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

            <p v-if="isManual" class="br-note">
              <n-button size="tiny" quaternary @click="resetSides">{{
                $t('br.detail.reset')
              }}</n-button>
            </p>

            <h3>{{ $t('br.timeline.title') }}</h3>
            <BattleTimeline
              :timeline="timeline"
              :side-ids="rows.map((row) => row.id)"
              :labels="Object.fromEntries(rows.map((row) => [row.id, row.label]))"
            />
            <p class="br-note">
              {{
                $t('br.timeline.axis', {
                  start: formatUtc(timeline.startMs),
                  end: formatUtc(timeline.startMs + timeline.buckets.length * timeline.bucketMs),
                  minutes: timeline.bucketMs / 60000,
                })
              }}
            </p>

            <template v-if="childList.length">
              <h3>{{ $t(`br.children.${current.unit.level}`, { count: childList.length }) }}</h3>
              <div class="br-scroll">
                <table class="br-table br-children">
                  <thead>
                    <tr>
                      <th>{{ $t('br.kills.time') }}</th>
                      <th>{{ $t('br.children.place') }}</th>
                      <th class="num">{{ $t('br.cols.kills') }}</th>
                      <th class="num">{{ $t('br.children.value') }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="child in childList" :key="child.id">
                      <td class="num">
                        <a :href="child.url" target="_blank" rel="noopener noreferrer">
                          {{ formatUtc(Date.parse(child.startedAt)) }}
                        </a>
                        <span class="br-muted">{{ childDuration(child) }}</span>
                      </td>
                      <td>
                        {{ systemList(child.systems) }}
                        <span v-if="child.offsetKm !== undefined" class="br-muted">
                          ·
                          {{
                            $t('br.children.offset', { distance: formatDistance(child.offsetKm) })
                          }}
                        </span>
                        <span v-if="child.children > 1" class="br-muted">
                          · {{ $t('br.children.inside', { count: child.children }) }}
                        </span>
                      </td>
                      <td class="num">{{ child.kills }}</td>
                      <td class="num">{{ formatCompactPrice(child.isk) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>

            <template v-if="current.unit.links?.length">
              <h3>{{ $t('br.links.title') }}</h3>
              <ul class="br-links">
                <li v-for="(link, index) in current.unit.links" :key="index">
                  {{ linkText(link) }}
                </li>
              </ul>
            </template>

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
            <h3>{{ $t('br.kills.title', { count: killList.length }) }}</h3>
            <div class="br-scroll">
              <table class="br-table br-kills">
                <thead>
                  <tr>
                    <th>{{ $t('br.kills.time') }}</th>
                    <th v-if="current.unit.systems.length > 1">{{ $t('br.kills.system') }}</th>
                    <th>{{ $t('br.kills.ship') }}</th>
                    <th>{{ $t('br.kills.victim') }}</th>
                    <th>{{ $t('br.kills.side') }}</th>
                    <th class="num">{{ $t('br.kills.value') }}</th>
                    <th class="num">{{ $t('br.cols.points') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in killList" :key="row.killmailID">
                    <td class="num">
                      <a :href="row.url" target="_blank" rel="noopener noreferrer">
                        {{ formatUtc(Date.parse(row.time)) }}
                      </a>
                    </td>
                    <td v-if="current.unit.systems.length > 1">
                      {{ systemName(row.solarSystemID) }}
                    </td>
                    <td>{{ shipName(row.shipTypeID) }}</td>
                    <td>{{ row.victimParty ? partyName(row.victimParty) : '—' }}</td>
                    <td>{{ row.sideId ? (sideLabels[row.sideId] ?? row.sideId) : '—' }}</td>
                    <td class="num">{{ formatCompactPrice(row.isk) }}</td>
                    <td class="num">{{ row.points }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="br-note">{{ $t('br.kills.hint') }}</p>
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
import BattleTimeline from '@/components/BattleReport/BattleTimeline.vue';
import {
  analyzeKills,
  entityIdsOf,
  unitOfEngagement,
  type BattleLevel,
  type BattleUnit,
} from '@/tools/br/analysis';
import type { UnitLink } from '@/tools/br/battle';
import {
  buildShareModel,
  canvasToBlob,
  copyImageBlob,
  downloadBlob,
  renderShareCanvas,
} from '@/tools/br/share';
import { buildChildList, buildKillList, type ChildRow } from '@/tools/br/killList';
import { buildTimeline } from '@/tools/br/timeline';
import { analyzeOperation } from '@/tools/br/operation';
import {
  expandBattles,
  expandOperations,
  type BattleExpansion,
  type OperationExpansion,
} from '@/tools/br/track';
import { loadTopology } from '@/tools/br/topologyLoader';
import {
  discoverEngagements,
  parseKillInput,
  parseUtcTime,
  type DiscoverResult,
} from '@/tools/br/discover';
import { OTHER_SIDE, type PartyKey } from '@/tools/br/sides';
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
const level = ref<BattleLevel>('engagement');
const ourSideId = ref('side-1');
const opExpansion = ref<OperationExpansion | null>(null);
const opKey = ref('');
/** 战斗层的起点：用户在遭遇层选中的那个遭遇 */
const seedEngagementId = ref<number | undefined>();
const expansion = ref<BattleExpansion | null>(null);
const expansionSeed = ref<number | undefined>();
const expanding = ref(false);
const expandError = ref('');
/** 手动调整过的归属，按 层级:单元 保存 */
const manual = ref(new Map<string, Map<PartyKey, string>>());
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

const systemList = (ids: number[]) => ids.map((id) => systemName(id)).join(' → ');

const seedUnit = computed(() => {
  const engagement = result.value?.engagements.find((e) => e.id === seedEngagementId.value);
  return engagement ? unitOfEngagement(engagement) : undefined;
});
const seedAnalysis = computed(() =>
  seedUnit.value ? analyzeKills(seedUnit.value.kills) : undefined,
);
const seedSides = computed(() =>
  (seedAnalysis.value?.sides ?? []).map((side, index) => ({
    id: side.id,
    label:
      i18n.t('br.detail.side', { n: index + 1 }) +
      ': ' +
      side.parties.slice(0, 2).map(partyName).join(', '),
  })),
);
const oursParties = computed(
  () => seedAnalysis.value?.sides.find((side) => side.id === ourSideId.value)?.parties ?? [],
);

const unitList = computed<BattleUnit[]>(() =>
  level.value === 'operation'
    ? (opExpansion.value?.operations ?? [])
    : level.value === 'battle'
      ? (expansion.value?.battles ?? [])
      : (result.value?.engagements ?? []).map(unitOfEngagement),
);
const units = computed(() =>
  unitList.value.map((unit) => ({
    unit,
    isk: unit.kills.reduce((sum, kill) => sum + (kill.zkb?.totalValue ?? kill.iskValue), 0),
  })),
);
const unitKey = (unit: BattleUnit) => `${unit.level}:${unit.id}`;
const currentUnit = computed(() => unitList.value.find((unit) => unit.id === selectedId.value));
const current = computed(() => {
  const unit = currentUnit.value;
  if (!unit) return undefined;
  const override = manual.value.get(unitKey(unit));
  const analysis =
    unit.level === 'operation' && !override
      ? analyzeOperation(unit, new Set(oursParties.value))
      : analyzeKills(unit.kills, override);
  return { unit, analysis };
});
const isManual = computed(
  () => !!currentUnit.value && manual.value.has(unitKey(currentUnit.value)),
);

const timeline = computed(() => {
  const entry = current.value;
  if (!entry) return { bucketMs: 60_000, startMs: 0, buckets: [] };
  const span = Date.parse(entry.unit.endedAt) - Date.parse(entry.unit.startedAt);
  const bucketMs = Math.max(1, Math.ceil(span / 120 / 60_000)) * 60_000;
  return buildTimeline(entry.unit.kills, entry.analysis.assignment, bucketMs);
});

const sharing = ref(false);
const shareStatus = ref('');
const copyShare = async () => {
  const entry = current.value;
  if (!entry) return;
  sharing.value = true;
  shareStatus.value = '';
  try {
    const { unit, analysis } = entry;
    const model = buildShareModel({
      title: `${i18n.t(`br.level.${unit.level}`)} · ${systemList(unit.systems)}`,
      subtitle: i18n.t('br.share.range', {
        start: formatUtc(Date.parse(unit.startedAt)),
        end: formatUtc(Date.parse(unit.endedAt)),
      }),
      summary: i18n.t('br.detail.summary', {
        kills: unit.kills.length,
        isk: formatCompactPrice(analysis.iskTotal),
        points: analysis.pointsTotal,
      }),
      columns: {
        side: i18n.t('br.detail.sideColumn'),
        pilots: i18n.t('br.cols.pilots'),
        kills: i18n.t('br.cols.kills'),
        losses: i18n.t('br.cols.losses'),
        iskKilled: i18n.t('br.cols.iskKilled'),
        iskLost: i18n.t('br.cols.iskLost'),
        efficiency: i18n.t('br.cols.efficiency'),
        points: i18n.t('br.cols.points'),
      },
      rows: rows.value.map((row) => ({
        id: row.id,
        label: row.label,
        parties: row.parties,
        stats: row.stats,
        ships: row.ships.map((ship) => ({
          name: shipName(ship.typeID),
          flown: ship.flown,
          lost: ship.lost,
        })),
      })),
      timeline: timeline.value,
      timelineCaption: i18n.t('br.timeline.title'),
      note: i18n.t('br.note'),
      footer: 'EVE Multitool · zKillboard · ESI',
      formatIsk: formatCompactPrice,
      shipLine: (name, flown, lost) => `${name} ${flown}/${lost}`,
    });
    const blob = await canvasToBlob(renderShareCanvas(model));
    if (await copyImageBlob(blob)) {
      shareStatus.value = i18n.t('br.share.copied');
    } else {
      downloadBlob(blob, `battle-report-${unit.id}.png`);
      shareStatus.value = i18n.t('br.share.downloaded');
    }
  } catch {
    shareStatus.value = i18n.t('br.share.failed');
  } finally {
    sharing.value = false;
  }
};

const moveParty = (party: PartyKey, sideId: string) => {
  const entry = current.value;
  if (!entry) return;
  const next = new Map(entry.analysis.assignment);
  next.set(party, sideId);
  manual.value = new Map(manual.value).set(unitKey(entry.unit), next);
};
const resetSides = () => {
  const unit = currentUnit.value;
  if (!unit) return;
  const next = new Map(manual.value);
  next.delete(unitKey(unit));
  manual.value = next;
};

const linkText = (link: UnitLink): string => {
  const kind = i18n.t(`br.links.kind.${link.kind}`, {
    jumps: link.jumps ?? 0,
    ly: (link.lightYears ?? 0).toFixed(1),
  });
  return i18n.t('br.links.line', {
    kind,
    confidence: i18n.t(`br.links.confidence.${link.confidence}`),
    overlap: Math.round(link.overlap * 100),
    gap: Math.round(link.gapMs / 60_000),
  });
};

interface Row {
  id: string;
  label: string;
  parties: string;
  partyKeys: PartyKey[];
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
        partyKeys: parties,
        stats,
        ships: [...stats.ships.entries()]
          .map(([typeID, usage]) => ({ typeID, ...usage }))
          .sort((a, b) => b.flown + b.lost - (a.flown + a.lost) || a.typeID - b.typeID)
          .slice(0, 8),
      },
    ];
  });
});

const sideLabels = computed(() => Object.fromEntries(rows.value.map((row) => [row.id, row.label])));
const killList = computed(() =>
  current.value ? buildKillList(current.value.unit.kills, current.value.analysis.assignment) : [],
);

const childList = computed(() => (current.value ? buildChildList(current.value.unit) : []));
const AU_KM = 149_597_871;
const formatDistance = (km: number): string =>
  km >= 1_000_000 ? `${(km / AU_KM).toFixed(1)} AU` : `${km.toLocaleString()} km`;
const childDuration = (child: ChildRow): string => {
  const minutes = Math.round((Date.parse(child.endedAt) - Date.parse(child.startedAt)) / 60000);
  return minutes > 0 ? ` +${minutes}m` : '';
};

const sideOptions = computed(() => rows.value.map((row) => ({ id: row.id, label: row.label })));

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
    for (const kill of entry.unit.kills) typeIDs.add(kill.victim.shipTypeID);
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

const expand = async () => {
  const found = result.value;
  const seedId = seedEngagementId.value;
  const seedEngagement = found?.engagements.find((engagement) => engagement.id === seedId);
  if (!seedEngagement || seedId === undefined) return;
  if (expansion.value && expansionSeed.value === seedId) {
    selectedId.value = expansion.value.selectedID;
    return;
  }
  expanding.value = true;
  expandError.value = '';
  try {
    const seed = unitOfEngagement(seedEngagement);
    const expanded = await expandBattles(
      zkillClient,
      { seed, kills: seed.kills, marginMs: 30 * 60_000 },
      loadTopology,
    );
    expansion.value = expanded;
    expansionSeed.value = seedId;
    selectedId.value = expanded.selectedID;
    await loadLabels(expanded.kills, [
      ...new Set(expanded.kills.map((kill) => kill.solarSystemID)),
    ]);
  } catch (caught) {
    expandError.value = i18n.t('br.errors.trackFailed', { message: (caught as Error).message });
    level.value = 'engagement';
  } finally {
    expanding.value = false;
  }
};

const expandOperation = async () => {
  const seed = seedUnit.value;
  if (!seed || !oursParties.value.length) return;
  const key = `${seed.id}:${ourSideId.value}`;
  if (opExpansion.value && opKey.value === key) {
    selectedId.value = opExpansion.value.selectedID;
    return;
  }
  expanding.value = true;
  expandError.value = '';
  try {
    const expanded = await expandOperations(
      zkillClient,
      { seed, ours: oursParties.value, marginMs: 3 * 3_600_000 },
      loadTopology,
    );
    opExpansion.value = expanded;
    opKey.value = key;
    selectedId.value = expanded.selectedID;
    await loadLabels(expanded.kills, [
      ...new Set(expanded.kills.map((kill) => kill.solarSystemID)),
    ]);
  } catch (caught) {
    expandError.value = i18n.t('br.errors.trackFailed', { message: (caught as Error).message });
    level.value = 'engagement';
  } finally {
    expanding.value = false;
  }
};

watch(level, async (value) => {
  if (value === 'battle') {
    await expand();
  } else if (value === 'operation') {
    await expandOperation();
  } else {
    selectedId.value = seedEngagementId.value;
  }
});
watch(ourSideId, async () => {
  if (level.value === 'operation') await expandOperation();
});
watch(selectedId, (id) => {
  if (level.value === 'engagement') seedEngagementId.value = id;
});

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
    level.value = 'engagement';
    expansion.value = null;
    expansionSeed.value = undefined;
    opExpansion.value = null;
    opKey.value = '';
    ourSideId.value = 'side-1';
    expandError.value = '';
    manual.value = new Map();
    searchedSystem.value = target.systemID;
    seedEngagementId.value = found.selectedID;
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
.br-our {
  display: flex;
  align-items: center;
  gap: var(--s3);
  font-size: var(--t-sm);
  color: var(--muted);
}
.br-share {
  display: flex;
  align-items: center;
  gap: var(--s4);
}
.br-levels {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s4);
  align-items: center;
}
.br-move summary {
  cursor: pointer;
  color: var(--muted);
  font-size: var(--t-xs);
}
.br-move ul {
  list-style: none;
  margin: var(--s2) 0 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--s2);
}
.br-move li {
  display: flex;
  justify-content: space-between;
  gap: var(--s3);
  font-size: var(--t-xs);
}
.br-links {
  margin: 0;
  padding-left: var(--s7);
  font-size: var(--t-sm);
  color: var(--text-soft);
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
