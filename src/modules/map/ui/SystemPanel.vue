<template>
  <p v-if="!system" class="muted">{{ $t('map.detail.empty') }}</p>
  <div v-else class="detail">
    <div class="head">
      <h2>{{ system.name }} <SecurityTag :security="system.security" /></h2>
      <router-link
        v-if="!inSystemMap"
        v-slot="{ href, navigate }"
        :to="{ name: 'system-map', params: { id: system.id } }"
        custom
      >
        <n-button tag="a" size="small" :href="href" data-test="open-system-map" @click="navigate">
          <template #icon><img :src="SYSTEM_MAP_ICON" alt="" width="18" height="18" /></template>
          {{ $t('map.local.title') }}
        </n-button>
      </router-link>
    </div>
    <dl>
      <dt>{{ $t('map.detail.constellation') }}</dt>
      <dd>
        <AreaLink v-if="constellation" v-bind="areaLink('constellation')" @open="openArea">{{
          constellation
        }}</AreaLink>
        <template v-else>—</template>
      </dd>
      <dt>{{ $t('map.detail.region') }}</dt>
      <dd>
        <AreaLink v-if="region" v-bind="areaLink('region')" @open="openArea">{{ region }}</AreaLink>
        <template v-else>—</template>
      </dd>
      <dt>{{ $t('map.detail.sovereignty') }}</dt>
      <dd>
        <template v-if="holders.length">
          <template v-for="(holder, i) in holders" :key="holder.id">
            <template v-if="i"> · </template>
            <router-link
              v-if="holder.route"
              :to="{ name: holder.route, params: { id: holder.id } }"
              >{{ holder.name }}</router-link
            >
            <template v-else>{{ holder.name }}</template>
          </template>
          · {{ $t(holders[0]!.route ? 'map.sov.player' : 'map.sov.npc') }}
        </template>
        <template v-else>{{ $t('map.sov.none') }}</template>
      </dd>
      <div v-for="row in lore" :key="row.label" class="lore" data-test="lore">
        <dt>{{ row.label }}</dt>
        <dd><LoreText :text="row.text" /></dd>
      </div>
      <dt>{{ $t('map.detail.kills1h') }}</dt>
      <dd class="num">
        {{
          unlisted
            ? $t('map.detail.notProvided')
            : kills
              ? $t('map.detail.killsValue', {
                  ships: kills.get(system.id)?.ships ?? 0,
                  pods: kills.get(system.id)?.pods ?? 0,
                })
              : '—'
        }}
      </dd>
      <dt>{{ $t('map.detail.npc1h') }}</dt>
      <dd class="num">
        {{
          unlisted ? $t('map.detail.notProvided') : kills ? (kills.get(system.id)?.npc ?? 0) : '—'
        }}
      </dd>
      <template v-if="period !== 1">
        <dt>{{ $t('map.detail.heat', { period: $t(`map.heat.period${period}`) }) }}</dt>
        <dd class="num">{{ heatText }}</dd>
      </template>
      <dt>{{ $t('map.detail.jumps1h') }}</dt>
      <dd class="num">
        {{ unlisted ? $t('map.detail.notProvided') : jumps ? (jumps.get(system.id) ?? 0) : '—' }}
      </dd>
      <template v-for="row in extraRows" :key="row[0]">
        <dt>{{ row[0] }}</dt>
        <dd class="num">{{ row[1] }}</dd>
      </template>
    </dl>
    <router-link
      v-if="unlisted"
      class="br-link"
      :to="{ name: 'wormhole-system', params: { system: system.id } }"
      >{{ $t('map.detail.openWormhole') }}</router-link
    >
    <PlanetStats :system-id="system.id" :lang="lang" />
    <n-space size="small">
      <n-button size="tiny" @click="emit('from', system.id)">{{ $t('map.actions.from') }}</n-button>
      <n-button size="tiny" @click="emit('via', system.id)">{{ $t('map.actions.via') }}</n-button>
      <n-button size="tiny" @click="emit('to', system.id)">{{ $t('map.actions.to') }}</n-button>
      <n-button size="tiny" @click="emit('avoid', system.id)">{{
        $t('map.actions.avoid')
      }}</n-button>
    </n-space>
    <router-link class="br-link" :to="battleReport">{{
      $t('map.detail.openBattleReport')
    }}</router-link>
    <SendWaypoints ref="waypoints" :targets="[system.id]" single />
    <div class="mark">
      <n-input
        :value="mark?.note ?? ''"
        size="small"
        :placeholder="$t('map.marks.note')"
        :aria-label="$t('map.marks.note')"
        @update:value="(note: string) => emit('mark', system!.id, { note })"
      />
      <n-button size="small" @click="emit('mark', system.id, mark ? undefined : { note: '' })">{{
        mark ? $t('map.marks.remove') : $t('map.marks.add')
      }}</n-button>
    </div>
    <h3>{{ $t('map.detail.neighbours') }}</h3>
    <p v-if="!neighbours.length" class="muted">{{ $t('map.detail.noGates') }}</p>
    <ul v-else class="neighbours">
      <li v-for="next in neighbours" :key="next.id">
        <button type="button" @click="emit('select', next.id)">
          {{ next.name }} <SecurityTag :security="next.security" />
        </button>
      </li>
    </ul>
    <RecentKills :system-id="system.id" :lang="lang" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
import type { GateGraph } from '@/core/sde/gateRoute';
import { getUiIconUrl } from '@/core/sde/uiIcon';
import { formatCompactPrice } from '@/shared/price/format';
import type { Sovereignty, SystemKills } from '../domain/activity';
import type { Heat, KillPeriod } from '../domain/heat';
import { loadLandmarks, loadRegionDescription, type Landmark } from '../domain/landmarks';
import type { SystemMark } from '../domain/marks';
import type { EntitySystem } from '../domain/entityHeat';
import type { HoldingKind, HoldingSystemTotal } from '../domain/holdings';
import type { SourceValues } from '../domain/sources';
import type { Universe } from '@/shared/route/universe';
import { FIRST_UNKNOWN_SPACE_ID } from '@/shared/route/jump';
import AreaLink, { type MapArea } from './AreaLink.vue';
import LoreText from './LoreText.vue';
import PlanetStats from './PlanetStats.vue';
import RecentKills from './RecentKills.vue';
import SecurityTag from './SecurityTag.vue';
import SendWaypoints from './SendWaypoints.vue';

const props = defineProps<{
  universe: Universe;
  graph: GateGraph;
  systemId?: number;
  /** 已经在星系内地图里了，不再显示去那里的链接 */
  inSystemMap?: boolean;
  lang: string;
  sovereignty?: ReadonlyMap<number, Sovereignty>;
  kills?: ReadonlyMap<number, SystemKills>;
  jumps?: ReadonlyMap<number, number>;
  mark?: SystemMark;
  period: KillPeriod;
  heat?: Heat;
  sources?: Partial<SourceValues>;
  /** 当前选的角色、军团或联盟在各星系的击杀和损失 */
  entity?: ReadonlyMap<number, EntitySystem>;
  /** 登录角色的财产：种类 → 星系 → 合计 */
  mine?: Partial<Record<HoldingKind, ReadonlyMap<number, HoldingSystemTotal>>>;
}>();
const emit = defineEmits<{
  select: [id: number];
  from: [id: number];
  via: [id: number];
  to: [id: number];
  avoid: [id: number];
  mark: [id: number, mark: SystemMark | undefined];
  /** 在星图上看整个星域或星座 */
  area: [area: MapArea];
}>();
/** 和导航栏里星系内地图的图标相同 */
const SYSTEM_MAP_ICON = getUiIconUrl(21604);
const i18n = useI18n();
const waypoints = ref<InstanceType<typeof SendWaypoints>>();
defineExpose({ sendWaypoint: (append: boolean) => waypoints.value?.send(append) });

/** 把这个星系最近 24 小时带进战报页（战报页接受 systems、from、to） */
const battleReport = computed(() => {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = (ms: number) => {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
  };
  const now = Date.now();
  return {
    name: 'battle-report',
    query: {
      systems: String(props.systemId ?? ''),
      from: stamp(now - 24 * 3_600_000),
      to: stamp(now),
    },
  };
});

const system = computed(() =>
  props.systemId ? props.universe.systems.get(props.systemId) : undefined,
);
/** ESI 的击杀和跳跃统计不含虫洞空间，不能当成 0 */
const unlisted = computed(() => (props.systemId ?? 0) >= FIRST_UNKNOWN_SPACE_ID);
const neighbours = computed(() =>
  (props.graph.get(props.systemId ?? 0) ?? []).flatMap(
    (id) => props.universe.systems.get(id) ?? [],
  ),
);

const heatText = computed(() => {
  if (!props.heat) return '—';
  const row = props.heat.systems.get(props.systemId ?? 0);
  return i18n.t('map.detail.heatValue', {
    kills: row?.kills ?? 0,
    players: row ? row.kills - row.npcKills : 0,
    // 库里有击杀但价值还没从 zKill 补到时不显示 0
    value: row?.value ? formatCompactPrice(row.value) : '—',
  });
});

const FACTION_KEYS: Record<number, string> = {
  500001: 'caldari',
  500002: 'minmatar',
  500003: 'amarr',
  500004: 'gallente',
};
const factionName = (id: number) =>
  FACTION_KEYS[id] ? i18n.t(`map.fw.${FACTION_KEYS[id]}`) : String(id);

/** 其它数据源在这个星系上的情况；没数据的源不出现 */
const extraRows = computed<[string, string][]>(() => {
  const id = props.systemId ?? 0;
  const s = props.sources ?? {};
  const rows: [string, string][] = [];
  const date = (iso: string) => new Date(iso).toLocaleString();
  const incursion = s.incursions?.get(id);
  if (incursion) {
    rows.push([
      i18n.t('map.detail.incursion'),
      i18n.t('map.detail.incursionValue', {
        role: i18n.t(`map.incursion.${incursion.role}`),
        state: incursion.state,
        influence: Math.round(incursion.influence * 100),
      }),
    ]);
  }
  const fw = s.factionWarfare?.get(id);
  if (fw) {
    rows.push([
      i18n.t('map.detail.fw'),
      i18n.t('map.detail.fwValue', {
        owner: factionName(fw.owner),
        occupier: factionName(fw.occupier),
        state: fw.contested,
        points: fw.points,
        threshold: fw.threshold,
      }),
    ]);
  }
  for (const campaign of s.sovCampaigns?.get(id) ?? []) {
    rows.push([
      i18n.t('map.detail.campaign'),
      i18n.t('map.detail.campaignValue', {
        type: i18n.t(`map.campaign.${campaign.type}`),
        start: date(campaign.start),
      }),
    ]);
  }
  const sov = s.sovereignty?.get(id);
  if (sov?.development) {
    rows.push([
      i18n.t('map.detail.development'),
      i18n.t('map.detail.developmentValue', sov.development),
    ]);
  }
  if (sov?.allianceID) {
    rows.push([
      i18n.t('map.detail.window'),
      sov.vulnerability
        ? `${date(sov.vulnerability.start)} – ${date(sov.vulnerability.end)}`
        : i18n.t('map.detail.windowActive'),
    ]);
  }
  for (const [kind, totals] of Object.entries(props.mine ?? {})) {
    const row = totals?.get(id);
    if (row) {
      rows.push([
        i18n.t(`map.variant.mine.${kind}`),
        kind === 'assetValue' ? formatCompactPrice(row.total) : String(row.total),
      ]);
    }
  }
  const own = props.entity?.get(id);
  if (props.entity) {
    rows.push([
      i18n.t('map.detail.entity'),
      i18n.t('map.detail.entityValue', { kills: own?.kills ?? 0, losses: own?.losses ?? 0 }),
    ]);
  }
  const costs = s.industry?.get(id);
  if (costs) {
    for (const [activity, index] of Object.entries(costs)) {
      rows.push([i18n.t(`map.variant.industry.${activity}`), `${(index * 100).toFixed(2)}%`]);
    }
  }
  return rows;
});

const constellation = computed(
  () => props.universe.constellations.get(system.value?.constellationID ?? 0)?.name,
);
const region = computed(() => props.universe.regions.get(system.value?.regionID ?? 0));
const areaLink = (kind: MapArea['kind']) => ({
  area: { kind, id: system.value![`${kind}ID`] },
  /** 虫洞只在 3D 星图里有位置 */
  deep: !system.value!.flat,
  leave: !!props.inSystemMap,
});
const openArea = (area: MapArea) => emit('area', area);

// 官方简介：星域有自己的；星系、星座的只有写成地标的那几个
const landmarks = shallowRef<Landmark[]>([]);
const regionText = ref('');
watch(
  [() => system.value?.regionID, () => props.lang],
  async ([id, lang], _, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    regionText.value = '';
    if (!id) return;
    // 取不到时不显示简介，其他信息照常
    const [all, text] = await Promise.all([
      loadLandmarks(lang).catch(() => []),
      loadRegionDescription(id, lang).catch(() => ''),
    ]);
    if (stale) return;
    landmarks.value = all;
    regionText.value = text;
  },
  { immediate: true },
);
const lore = computed(() => {
  const { t } = i18n;
  const here = system.value;
  if (!here) return [];
  return [
    {
      label: here.name,
      text: landmarks.value.find((l) => l.systemID === here.id)?.text,
    },
    {
      label: `${t('map.detail.constellation')} · ${constellation.value}`,
      text: landmarks.value.find((l) => l.constellationID === here.constellationID)?.text,
    },
    { label: `${t('map.detail.region')} · ${region.value}`, text: regionText.value },
  ].flatMap(({ label, text }) => (text ? [{ label, text }] : []));
});

const holderIDs = computed<{ id: number; route?: string }[]>(() => {
  const sov = props.sovereignty?.get(props.systemId ?? 0);
  if (sov?.allianceID) {
    return [
      { id: sov.allianceID, route: 'intel-alliance' },
      ...(sov.corporationID ? [{ id: sov.corporationID, route: 'intel-corporation' }] : []),
    ];
  }
  const faction = sov?.factionID ?? system.value?.factionID;
  return faction ? [{ id: faction }] : [];
});
const resolved = ref(0);
watch(
  holderIDs,
  async (rows) => {
    if (!rows.length) return;
    await resolveEntityNames(rows.map((row) => row.id));
    resolved.value++;
  },
  { immediate: true },
);
const holders = computed(() => {
  void resolved.value;
  return holderIDs.value.map((row) => ({ ...row, name: getCachedEntityName(row.id) ?? row.id }));
});
</script>

<style scoped>
.detail {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
dl {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: var(--s1) var(--s4);
  margin: 0;
}
dt {
  color: var(--muted);
}
dd {
  margin: 0;
}
.head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  align-items: center;
  justify-content: space-between;
}
.head h2 {
  margin: 0;
}
.lore {
  grid-column: 1 / -1;
}
.mark {
  display: flex;
  gap: var(--s2);
}
.neighbours {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  list-style: none;
  padding: 0;
  margin: 0;
}
.neighbours button {
  background: var(--panel-2);
  border: 1px solid var(--border);
  border-radius: 4px;
  color: inherit;
  cursor: pointer;
  padding: 2px 8px;
}
.muted {
  color: var(--muted);
}
</style>
