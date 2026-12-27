<template>
  <div>
    <h3>{{ $t('map.detail.recent') }}</h3>
    <p v-if="loading" role="status" class="muted">{{ $t('map.loading') }}</p>
    <p v-else-if="error" role="alert" class="muted">{{ $t('map.detail.killsFailed') }}</p>
    <p v-else-if="!rows.length" class="muted">{{ $t('map.detail.noKills') }}</p>
    <template v-else>
      <p class="muted">{{ $t('map.detail.killCount', { count: total }) }}</p>
      <ul class="kills">
        <li v-for="row in rows" :key="row.killmailID">
          <!-- 铺满整行的链接：名字以外的地方（包括船图）点开都是 zKill -->
          <a
            class="kill-open"
            :href="row.url"
            target="_blank"
            rel="noopener noreferrer"
            title="zKillboard"
            :aria-label="`zKillboard: ${shipName(row.shipTypeID)}`"
          />
          <EveImage category="types" :id="row.shipTypeID" :size="28" />
          <span class="kill-main">
            <TypeLabel :type-id="row.shipTypeID" :name="shipName(row.shipTypeID)" :icon="false" />
            <EntityLink v-if="victimOf(row)" v-bind="victimOf(row)!" class="muted" />
          </span>
          <span class="kill-side num">
            <span>{{ formatCompactPrice(row.isk) }}</span>
            <span class="muted">{{ row.time.slice(5, 16).replace('T', ' ') }}</span>
          </span>
        </li>
      </ul>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import {
  buildKillList,
  ensureKillValues,
  EveImage,
  normalizeKills,
  type KillListRow,
} from '@/modules/battle-report';
import { killSource } from '@/core/capabilities/kills';
import { getCachedEntityName, resolveEntityNames } from '@/core/esi/entityNames';
import { pickLocale } from '@/core/sde/locale';
import { getType } from '@/core/sde/queries';
import EntityLink from '@/shared/entity/EntityLink.vue';
import { formatCompactPrice } from '@/shared/price/format';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{ systemId: number; lang: string }>();

const WINDOW_MS = 24 * 3_600_000;
const SHOWN = 25;

const rows = shallowRef<KillListRow[]>([]);
const shipNames = shallowRef(new Map<number, string>());
const shipName = (id: number) => shipNames.value.get(id) ?? String(id);
const total = ref('');
const loading = ref(false);
const error = ref(false);

/** 没有角色的（例如建筑）显示军团 */
const victimOf = (row: KillListRow) => {
  const id = row.victimCharacterID ?? row.victimCorporationID;
  if (!id) return undefined;
  const kind = row.victimCharacterID ? ('character' as const) : ('corporation' as const);
  return { kind, id, name: getCachedEntityName(id) };
};

let latest = 0;
watch(
  () => [props.systemId, props.lang],
  async () => {
    const ticket = ++latest;
    loading.value = true;
    error.value = false;
    rows.value = [];
    try {
      const entity = { type: 'systemID' as const, id: props.systemId };
      const now = Date.now();
      const since = now - WINDOW_MS;
      // 后端数据完整时一次拿到 24 小时；否则直连 zKill 取最新一页，再按时间过滤
      const full = await killSource.getWindow(entity, since, now);
      const raw = full ?? (await killSource.getKillmails({ entity }));
      const recent = raw.filter((kill) => Date.parse(kill.time) >= since);
      const shown = [...recent]
        .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
        .slice(0, SHOWN);
      await ensureKillValues(shown);
      const list = buildKillList(normalizeKills(shown), new Map()).reverse();
      const names = await Promise.all(
        [...new Set(list.map((row) => row.shipTypeID))].map(
          async (id) => [id, pickLocale((await getType(id))?.name, props.lang)] as const,
        ),
      );
      await resolveEntityNames(
        list.flatMap((row) => row.victimCharacterID ?? row.victimCorporationID ?? []),
      );
      if (ticket !== latest) return;
      shipNames.value = new Map(names);
      // 直连 zKill 只取一页：整页都在 24 小时内时，实际数量可能更多
      total.value = `${recent.length}${!full && recent.length === raw.length && raw.length >= 200 ? '+' : ''}`;
      rows.value = list;
    } catch {
      if (ticket === latest) error.value = true;
    } finally {
      if (ticket === latest) loading.value = false;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.kills {
  list-style: none;
  padding: 0;
  margin: 0;
}
.kills li {
  position: relative;
  display: flex;
  gap: var(--s2);
  align-items: center;
  padding: var(--s2) 0;
  border-top: 1px solid var(--line);
}
.kills li:hover {
  background: var(--panel-2);
}
.kill-open {
  position: absolute;
  inset: 0;
}
.kill-main,
.kill-side {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
/* 名字的链接只有文字那么宽，叠在整行的链接上面 */
.kill-main {
  flex: 1;
  align-items: flex-start;
}
.kill-main > * {
  position: relative;
  z-index: 1;
}
.kill-side {
  align-items: flex-end;
}
.muted {
  color: var(--muted);
}
</style>
