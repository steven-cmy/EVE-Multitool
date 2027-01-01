<template>
  <p v-if="!system" class="muted">{{ $t('map.detail.empty') }}</p>
  <div v-else class="detail">
    <div class="head">
      <h2>{{ system.name }} <SecurityTag :security="system.security" /></h2>
      <router-link v-slot="{ href, navigate }" :to="otherMap.to" custom>
        <a
          class="map-link"
          :href="href"
          :title="otherMap.label"
          :aria-label="otherMap.label"
          data-test="other-map"
          @click="navigate"
          ><GameIcon :name="inSystemMap ? 'layout-system' : 'solar-system'" :size="24"
        /></a>
      </router-link>
    </div>
    <n-button
      v-if="away"
      size="small"
      type="primary"
      data-test="enter-system"
      @click="emit('enter', system.id)"
      >{{ $t('map.local.enter', { name: system.name }) }}</n-button
    >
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
    </dl>
    <LoreText v-if="lore" :text="lore" data-test="lore" />
    <router-link
      v-if="unlisted"
      class="br-link"
      :to="{ name: 'wormhole-system', params: { system: system.id } }"
      >{{ $t('map.detail.openWormhole') }}</router-link
    >
    <n-space size="small">
      <n-button size="tiny" @click="emit('from', system.id)">{{ $t('map.actions.from') }}</n-button>
      <n-button size="tiny" @click="emit('via', system.id)">{{ $t('map.actions.via') }}</n-button>
      <n-button size="tiny" @click="emit('to', system.id)">{{ $t('map.actions.to') }}</n-button>
      <n-button size="tiny" @click="emit('avoid', system.id)">{{
        $t('map.actions.avoid')
      }}</n-button>
    </n-space>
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
    <section v-if="extra" class="extra" data-test="mode-detail">
      <h3 v-if="mode">{{ $t(`map.modes.${mode}`) }}</h3>
      <dl v-if="rows.length || holderChanges.length">
        <template v-for="row in rows" :key="row[0]">
          <dt>{{ row[0] }}</dt>
          <dd class="num">{{ row[1] }}</dd>
        </template>
        <template v-for="change in holderChanges" :key="change.at">
          <dt>{{ $t('map.history.change') }}</dt>
          <dd class="num">
            <i18n-t keypath="map.history.changeValue" scope="global">
              <template #time>{{ new Date(change.at * 1000).toLocaleString() }}</template>
              <template #from>
                <EntityLink v-if="change.from" kind="alliance" v-bind="change.from" />
                <template v-else>{{ $t('map.sov.none') }}</template>
              </template>
              <template #to>
                <EntityLink v-if="change.to" kind="alliance" v-bind="change.to" />
                <template v-else>{{ $t('map.sov.none') }}</template>
              </template>
            </i18n-t>
          </dd>
        </template>
      </dl>
      <template v-if="mode === 'insurgency'">
        <p v-if="allowsBubbles(system.security, insurgencyRow)" data-test="bubbles">
          {{ $t('map.insurgency.bubbles') }}
        </p>
        <p v-if="insurgencyAge !== undefined" class="muted" data-test="insurgency-age">
          {{ $t('map.camp.updated', { minutes: insurgencyAge }) }}
        </p>
      </template>
      <p v-if="front" class="muted" data-test="front-note">
        {{ $t('map.front.short')
        }}<HelpHint :label="$t('help.about')">{{ $t('map.front.note') }}</HelpHint>
      </p>
      <PlanetStats v-if="shows('planets')" :system-id="system.id" :lang="lang" />
      <template v-if="stationInfo">
        <h3>{{ $t('map.local.services') }}</h3>
        <p class="stations" data-test="station-count">
          {{ $t('map.color.stations') }}
          <span class="num">{{ stationInfo.count }}</span>
        </p>
        <ul v-if="stationInfo.services.length" class="services" data-test="services">
          <li v-for="[service, count] in stationInfo.services" :key="service">
            {{ $t(`map.variant.services.${service}`) }} <span class="num">× {{ count }}</span>
          </li>
        </ul>
      </template>
      <OreStats v-if="shows('ore')" kind="system" :id="system.id" :lang="lang" :untitled="!!mode" />
      <template v-if="shows('statistics')">
        <router-link class="br-link" :to="battleReport">{{
          $t('map.detail.openBattleReport')
        }}</router-link>
        <RecentKills :system-id="system.id" :lang="lang" />
      </template>
    </section>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import EntityLink from '@/shared/entity/EntityLink.vue';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
import type { GateGraph } from '@/core/sde/gateRoute';
import { formatCompactPrice } from '@/shared/price/format';
import { advantageSides } from '../domain/advantage';
import { bulwarkOf, enemyOf, frontsOf } from '../domain/frontlines';
import type { Sovereignty, SystemKills } from '../domain/activity';
import type { Heat, KillPeriod } from '../domain/heat';
import { stageParams } from '../domain/discText';
import { allowsBubbles, type InsurgencyLevel, type SystemInsurgency } from '../domain/insurgency';
import { insideOf, starMapOf } from './starMapLink';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { loadLandmarks, type Landmark } from '../domain/landmarks';
import type { SystemMark } from '../domain/marks';
import type { ModeGroupID } from '../domain/modes';
import type { EntitySystem } from '../domain/entityHeat';
import {
  CORPORATION_KINDS,
  isCount,
  type HoldingKind,
  type HoldingSystemTotal,
} from '../domain/holdings';
import type { SourceValues } from '../domain/sources';
import { STATION_SERVICES, type Universe } from '@/shared/route/universe';
import { FIRST_UNKNOWN_SPACE_ID } from '@/shared/route/jump';
import AreaLink, { type MapArea } from './AreaLink.vue';
import GameIcon from './GameIcon.vue';
import LoreText from './LoreText.vue';
import OreStats from './OreStats.vue';
import PlanetStats from './PlanetStats.vue';
import RecentKills from './RecentKills.vue';
import SecurityTag from './SecurityTag.vue';
import SendWaypoints from './SendWaypoints.vue';

const props = defineProps<{
  universe: Universe;
  graph: GateGraph;
  systemId?: number;
  /** 在星系里面看：地图图标改为通往星图 */
  inSystemMap?: boolean;
  /** 在星系里面看别的星系：给一个进去的按钮 */
  away?: boolean;
  lang: string;
  sovereignty?: ReadonlyMap<number, Sovereignty>;
  kills?: ReadonlyMap<number, SystemKills>;
  jumps?: ReadonlyMap<number, number>;
  mark?: SystemMark;
  period: KillPeriod;
  heat?: Heat;
  sources?: Partial<SourceValues>;
  /** 海盗入侵；没有可用的数据时为空 */
  insurgency?: ReadonlyMap<number, SystemInsurgency>;
  /** 海盗入侵的数据是几分钟前的 */
  insurgencyAge?: number;
  /** 当前选的角色、军团或联盟在各星系的击杀和损失 */
  entity?: ReadonlyMap<number, EntitySystem>;
  /** 图下方选中的那一组功能：只写和它有关的数据；不给时全写 */
  mode?: ModeGroupID | 'none';
  /** 登录角色的财产：种类 → 星系 → 合计 */
  mine?: Partial<Record<HoldingKind, ReadonlyMap<number, HoldingSystemTotal>>>;
}>();
const emit = defineEmits<{
  select: [id: number];
  enter: [id: number];
  from: [id: number];
  via: [id: number];
  to: [id: number];
  avoid: [id: number];
  mark: [id: number, mark: SystemMark | undefined];
  /** 在星图上看整个星域或星座 */
  area: [area: MapArea];
}>();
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
/** 星图和星系里面互相通往 */
const otherMap = computed(() =>
  props.inSystemMap
    ? {
        to: starMapOf(props.systemId!, system.value?.flat),
        label: i18n.t('map.local.showOnMap'),
      }
    : {
        to: insideOf(props.systemId!),
        label: i18n.t('map.detail.openSystemMap'),
      },
);
const neighbours = computed(() =>
  (props.graph.get(props.systemId ?? 0) ?? []).flatMap(
    (id) => props.universe.systems.get(id) ?? [],
  ),
);

/** 全写时列出空间站数和有哪些服务；选了某一组时由那一组写 */
const stationInfo = computed(() => {
  const { stations, services } = props.universe;
  if (props.mode || !stations) return undefined;
  const id = props.systemId ?? 0;
  const counts = services?.get(id);
  return {
    count: stations.get(id)?.length ?? 0,
    services: STATION_SERVICES.map((service, i) => [service, counts?.[i] ?? 0] as const).filter(
      ([, count]) => count > 0,
    ),
  };
});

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

const insurgencyRow = computed(() => props.insurgency?.get(props.systemId ?? 0));
const shows = (group: ModeGroupID) => !props.mode || props.mode === group;
const fronts = computed(
  () =>
    props.sources?.factionWarfare &&
    frontsOf(props.sources.factionWarfare, props.graph, props.universe.systems),
);
const front = computed(() =>
  shows('militia') ? fronts.value?.get(props.systemId ?? 0) : undefined,
);
/** 名称解析好一批就加一 */
const resolved = ref(0);
/** 记录到的主权变更，只列最近几条 */
const changes = computed(
  () => props.sources?.sovChanges?.systems.get(props.systemId ?? 0)?.slice(0, 5) ?? [],
);
/** 选中功能的数据，每行 [名称, 内容]；取不到或 ESI 不提供的写横杠 */
const rows = computed<[string, string][]>(() => {
  const id = props.systemId ?? 0;
  const s = props.sources ?? {};
  const { t } = i18n;
  const out: [string, string][] = [];
  const date = (iso: string) => new Date(iso).toLocaleString();
  /** 只看这一组时没有也写横杠；全写时没有的不占地方 */
  const add = (label: string, text: string | undefined) =>
    (text !== undefined || props.mode) && out.push([label, text ?? '—']);
  if (shows('statistics')) {
    const count = <T,>(all: ReadonlyMap<number, T> | undefined, read: (row?: T) => string) =>
      all && !unlisted.value ? read(all.get(id)) : '—';
    out.push([
      t('map.detail.kills1h'),
      count(props.kills, (k) =>
        t('map.detail.killsValue', { ships: k?.ships ?? 0, pods: k?.pods ?? 0 }),
      ),
    ]);
    out.push([t('map.detail.npc1h'), count(props.kills, (k) => String(k?.npc ?? 0))]);
    out.push([t('map.detail.jumps1h'), count(props.jumps, (n) => String(n ?? 0))]);
    if (props.period !== 1)
      out.push([
        t('map.detail.heat', { period: t(`map.heat.period${props.period}`) }),
        heatText.value,
      ]);
    if (props.entity) {
      const own = props.entity.get(id);
      out.push([
        t('map.detail.entity'),
        t('map.detail.entityValue', { kills: own?.kills ?? 0, losses: own?.losses ?? 0 }),
      ]);
    }
  }
  const { stations } = props.universe;
  if (props.mode === 'space') {
    out.push([t('map.color.stations'), stations ? String(stations.get(id)?.length ?? 0) : '—']);
    out.push([t('map.color.starColor'), system.value?.star ?? '—']);
  }
  if (props.mode === 'services') {
    const { services } = props.universe;
    STATION_SERVICES.forEach((service, column) =>
      out.push([
        t(`map.variant.services.${service}`),
        services ? String(services.get(id)?.[column] ?? 0) : '—',
      ]),
    );
  }
  if (shows('conflict')) {
    const incursion = s.incursions?.get(id);
    add(
      t('map.detail.incursion'),
      incursion &&
        t('map.detail.incursionValue', {
          role: t(`map.incursion.${incursion.role}`),
          state: incursion.state,
          influence: Math.round(incursion.influence * 100),
        }),
    );
  }
  if (props.mode === 'insurgency' || (shows('insurgency') && insurgencyRow.value)) {
    const row = insurgencyRow.value;
    const none = props.insurgency && !row ? t('map.insurgency.none') : undefined;
    const stage = (level?: InsurgencyLevel) =>
      level && t('map.insurgency.stage', stageParams(level, langStore.getShortLocale() ?? 'en'));
    add(
      t('map.insurgency.pirates'),
      none ?? (row && (props.universe.factions?.get(row.factionID) ?? String(row.factionID))),
    );
    if (!none) {
      add(t('map.color.corruption'), stage(row?.corruption));
      add(t('map.color.suppression'), stage(row?.suppression));
    }
  }
  if (shows('militia')) {
    const fw = s.factionWarfare?.get(id);
    add(
      t('map.detail.fw'),
      fw &&
        t('map.detail.fwValue', {
          owner: factionName(fw.owner),
          occupier: factionName(fw.occupier),
          state: fw.contested,
          points: fw.points,
          threshold: fw.threshold,
        }),
    );
    const bulwark = !fw && bulwarkOf(id);
    if (bulwark) {
      add(t('map.color.fronts'), `${t('map.front.bulwark')} · ${factionName(bulwark)}`);
    }
    if (fw) {
      add(t('map.color.fronts'), front.value && t(`map.front.${front.value}`));
      const advantage = s.advantage?.get(id);
      const sides = advantage && advantageSides(advantage, fw);
      add(
        t('map.color.advantage'),
        sides &&
          t('map.advantage.value', {
            occupier: factionName(fw.occupier),
            own: sides.occupier,
            attacker: factionName(enemyOf(fw.occupier) ?? 0),
            other: sides.attacker,
          }),
      );
    }
  }
  if (shows('sovereignty')) {
    const sov = s.sovereignty?.get(id);
    add(
      t('map.detail.development'),
      sov?.development && t('map.detail.developmentValue', sov.development),
    );
    add(
      t('map.detail.window'),
      sov?.allianceID
        ? sov.vulnerability
          ? `${date(sov.vulnerability.start)} – ${date(sov.vulnerability.end)}`
          : t('map.detail.windowActive')
        : undefined,
    );
    if (props.mode)
      add(t('map.detail.claimed'), sov?.claimedSince ? date(sov.claimedSince) : undefined);
    const standing = props.mine?.standings?.get(id);
    if (standing) out.push([t('map.variant.mine.standings'), standing.total.toFixed(2)]);
    for (const { start, end } of s.skyhooks?.get(id) ?? [])
      out.push([t('map.color.skyhooks'), `${date(start)} – ${date(end)}`]);
    for (const { type, start } of s.sovCampaigns?.get(id) ?? []) {
      out.push([
        t('map.detail.campaign'),
        t('map.detail.campaignValue', { type: t(`map.campaign.${type}`), start: date(start) }),
      ]);
    }
  }
  if (shows('personal')) {
    for (const [kind, totals] of Object.entries(props.mine ?? {})) {
      const row = totals?.get(id);
      if (row && isCount(kind as HoldingKind) && !CORPORATION_KINDS.has(kind as HoldingKind))
        out.push([
          t(`map.variant.mine.${kind}`),
          kind === 'assetValue' ? formatCompactPrice(row.total) : String(row.total),
        ]);
    }
  }
  if (shows('corporation')) {
    for (const kind of CORPORATION_KINDS) {
      const row = props.mine?.[kind]?.get(id);
      if (row) out.push([t(`map.variant.mine.${kind}`), String(row.total)]);
    }
  }
  if (shows('industry')) {
    const costs = s.industry?.get(id);
    if (!costs) add(t('map.modes.industry'), undefined);
    for (const [activity, index] of Object.entries(costs ?? {}))
      out.push([t(`map.variant.industry.${activity}`), `${(index * 100).toFixed(2)}%`]);
  }
  return out;
});
/** 主权易手记录，联盟名链接到情报 */
const holderChanges = computed(() => {
  void resolved.value;
  if (!shows('sovereignty')) return [];
  const holder = (id?: number | null) => (id ? { id, name: getCachedEntityName(id) } : undefined);
  return changes.value.map(({ at, fromAllianceId, toAllianceId }) => ({
    at,
    from: holder(fromAllianceId),
    to: holder(toAllianceId),
  }));
});
/** 这一组有没有可写的 */
const extra = computed(
  () =>
    rows.value.length > 0 ||
    holderChanges.value.length > 0 ||
    shows('planets') ||
    shows('ore') ||
    shows('statistics'),
);

const constellation = computed(
  () => props.universe.constellations.get(system.value?.constellationID ?? 0)?.name,
);
const region = computed(() => props.universe.regions.get(system.value?.regionID ?? 0));
const areaLink = (kind: MapArea['kind']) => ({
  area: { kind, id: system.value![`${kind}ID`] },
  /** 虫洞只在 3D 星图里有位置 */
  deep: !system.value!.flat,
});
const openArea = (area: MapArea) => emit('area', area);

// 官方简介：只有写成地标的那几个星系有；星座和星域的在它们自己的面板里
const langStore = useLanguageStore();
const landmarks = shallowRef<Landmark[]>([]);
watch(
  () => langStore.getShortLocale() ?? 'en',
  async (lang, _, onCleanup) => {
    let stale = false;
    onCleanup(() => (stale = true));
    // 取不到时不显示简介，其他信息照常
    const all = await loadLandmarks(lang, lang).catch(() => []);
    if (!stale) landmarks.value = all;
  },
  { immediate: true },
);
const lore = computed(() => landmarks.value.find((l) => l.systemID === props.systemId)?.text);

/** SDE 里 NPC 势力的名字，跟界面语言走；ESI 的 `/universe/names` 只有英文 */
const npcName = (id: number) => props.universe.factions?.get(id);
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
watch(
  () => [
    ...holderIDs.value.map((row) => row.id).filter((id) => !npcName(id)),
    ...changes.value.flatMap((row) => [row.fromAllianceId ?? [], row.toAllianceId ?? []].flat()),
  ],
  async (ids) => {
    if (!ids.length) return;
    await resolveEntityNames(ids);
    resolved.value++;
  },
  { immediate: true },
);
const holders = computed(() => {
  void resolved.value;
  return holderIDs.value.map((row) => ({
    ...row,
    name: npcName(row.id) ?? getCachedEntityName(row.id) ?? row.id,
  }));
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
.map-link {
  display: inline-flex;
  padding: 4px;
}
.head h2 {
  margin: 0;
}
.extra {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
  padding-top: var(--s3);
  border-top: 1px solid var(--line);
}
.mark {
  display: flex;
  gap: var(--s2);
}
.stations {
  margin: 0;
}
.services {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2);
  margin: var(--s2) 0 0;
  padding: 0;
  list-style: none;
}
.services li {
  padding: 1px 6px;
  font-size: var(--t-sm);
  border: 1px solid var(--line);
  border-radius: 4px;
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
  border: 1px solid var(--line);
  border-radius: 4px;
  color: inherit;
  cursor: pointer;
  padding: 2px 8px;
}
.muted {
  color: var(--muted);
}
</style>
