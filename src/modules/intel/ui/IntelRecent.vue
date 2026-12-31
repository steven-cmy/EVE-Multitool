<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ExternalLink } from '@vicons/tabler';
import IntelSecurity from './IntelSecurity.vue';
import OutboundLink from '@/shared/link/OutboundLink.vue';
import LocationLink from '@/shared/location/LocationLink.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { useTypeNames } from '@/shared/type/useTypeNames';
import { recentRows, type RecentMode } from '../domain/ships';
import type { Field } from '../domain/stats';
import IntelShipIcon from './IntelShipIcon.vue';
import IntelSection from './IntelSection.vue';
import { intelRoute, zkillKillLink } from './route';
import { useFormat } from './useFormat';
import type { Block, KillData } from './useLookups';
import { keepOnBack } from '@/shared/back/pageMemory';

/** 最近击杀和损失：用页面已有的 90 天样本，不另发请求 */
const props = defineProps<{
  id: number;
  field: Field;
  kills: Block<KillData>;
  source: string;
  sampleNote: string;
  nameOf: (entity: number) => string;
  systemName: (system: number) => string;
  securityOf: (system: number) => number | undefined;
  /** 舰船页：本方只列开这艘船的飞行员 */
  ship?: number;
}>();

const { t } = useI18n();
const { number, isk } = useFormat();
const { nameOf: typeName } = useTypeNames();
const mode = ref<RecentMode>('all');
keepOnBack('intel.recentMode', mode);

const rows = computed(() =>
  props.kills.data
    ? recentRows(props.kills.data.kills, props.id, props.field, mode.value).map((row) => ({
        ...row,
        mine: props.ship ? row.mine.filter((pilot) => pilot.shipTypeID === props.ship) : row.mine,
      }))
    : [],
);
const time = (value: string) => value.slice(0, 16).replace('T', ' ');
const victimLink = (row: (typeof rows.value)[number]) => {
  const victim = row.kill.victim;
  if (victim.characterID) return intelRoute('character', victim.characterID);
  if (victim.corporationID) return intelRoute('corporation', victim.corporationID);
  return undefined;
};
const victimName = (row: (typeof rows.value)[number]) => {
  const victim = row.kill.victim;
  const id = victim.characterID ?? victim.corporationID;
  return id ? props.nameOf(id) : t('intel.recentNpc');
};
</script>

<template>
  <IntelSection
    class="intel-wide"
    :title="$t('intel.recentKills')"
    :source="source"
    :as-of="kills.at"
    :loading="kills.loading"
    :failed="kills.failed"
    :insufficient="!kills.data?.kills.length"
  >
    <template #head>
      <n-radio-group v-model:value="mode" size="small" name="intel-recent-mode">
        <n-radio-button value="all">{{ $t('intel.modeAll') }}</n-radio-button>
        <n-radio-button value="kills">{{ $t('intel.kills') }}</n-radio-button>
        <n-radio-button value="losses">{{ $t('intel.losses') }}</n-radio-button>
      </n-radio-group>
    </template>
    <p v-if="!rows.length" class="intel-muted">{{ $t('intel.none') }}</p>
    <table v-else class="intel-table intel-recent">
      <thead>
        <tr>
          <th>{{ $t('intel.recentTime') }}</th>
          <th>{{ $t('intel.system') }}</th>
          <th>{{ $t('intel.recentVictim') }}</th>
          <th>{{ $t('intel.recentMine') }}</th>
          <th class="num">{{ $t('intel.recentValue') }}</th>
          <th class="num">{{ $t('intel.recentPilots') }}</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.kill.killmailID" :class="{ 'intel-loss': row.loss }">
          <td class="num">{{ time(row.kill.time) }}</td>
          <td>
            <IntelSecurity
              v-if="securityOf(row.kill.solarSystemID) !== undefined"
              :security="securityOf(row.kill.solarSystemID)!"
            />{{ ' ' }}
            <LocationLink
              star-map
              :name="systemName(row.kill.solarSystemID)"
              :system-id="row.kill.solarSystemID"
            />
          </td>
          <td>
            <span class="intel-line">
              <IntelShipIcon :type-id="row.kill.victim.shipTypeID" />
              <span>
                <TypeLabel
                  :type-id="row.kill.victim.shipTypeID"
                  :name="typeName(row.kill.victim.shipTypeID)"
                  :icon="false"
                />
                <router-link v-if="victimLink(row)" :to="victimLink(row)!" class="intel-block">
                  {{ victimName(row) }}
                </router-link>
                <small v-else class="intel-muted intel-block">{{ victimName(row) }}</small>
              </span>
            </span>
          </td>
          <td>
            <template v-if="row.mine[0]">
              <span class="intel-line">
                <IntelShipIcon v-if="row.mine[0].shipTypeID" :type-id="row.mine[0].shipTypeID" />
                <span>
                  <router-link
                    v-if="row.mine[0].characterID"
                    :to="intelRoute('character', row.mine[0].characterID)"
                  >
                    {{ nameOf(row.mine[0].characterID) }}
                  </router-link>
                  <small v-if="row.mine[0].shipTypeID" class="intel-muted intel-block">
                    <TypeLabel
                      :type-id="row.mine[0].shipTypeID"
                      :name="typeName(row.mine[0].shipTypeID)"
                      :icon="false"
                    />
                    <template v-if="row.mine.length > 1">
                      · {{ $t('intel.recentMore', { count: row.mine.length - 1 }) }}
                    </template>
                  </small>
                </span>
              </span>
            </template>
            <span v-else class="intel-muted">—</span>
          </td>
          <td class="num">{{ row.kill.zkb ? isk(row.kill.zkb.totalValue) : '—' }}</td>
          <td class="num">{{ number(row.pilots) }}</td>
          <td>
            <span class="intel-links">
              <OutboundLink
                class="intel-link-button"
                :href="zkillKillLink(row.kill.killmailID)"
                :title="$t('intel.openZkillKill')"
              >
                zKill <n-icon :component="ExternalLink" />
              </OutboundLink>
              <router-link
                class="intel-link-button"
                :to="{ name: 'battle-report', query: { kill: row.kill.killmailID } }"
                :title="$t('intel.openBattleReport')"
                >{{ $t('home.cards.br.title') }}</router-link
              >
            </span>
          </td>
        </tr>
      </tbody>
    </table>
    <p class="intel-muted">{{ sampleNote }}</p>
  </IntelSection>
</template>

<style scoped>
.intel-loss {
  background: var(--danger-soft, rgb(208 48 80 / 14%));
}
.intel-loss td:nth-child(5) {
  color: var(--danger, #d03050);
}
.intel-recent td {
  vertical-align: middle;
}
.intel-links {
  display: flex;
  justify-content: flex-end;
  gap: var(--s4);
}
a.intel-link-button {
  display: inline-flex;
  align-items: center;
  gap: var(--s2);
  height: 28px;
  padding: 0 var(--s5);
  border: 1px solid var(--line);
  border-radius: var(--r2, 4px);
  color: inherit;
  font-size: var(--t-sm);
  text-decoration: none;
  white-space: nowrap;
}
a.intel-link-button:hover,
a.intel-link-button:focus-visible {
  border-color: var(--accent);
  background: var(--hover, rgba(128, 128, 128, 0.15));
  color: var(--accent);
}
.intel-recent th.num,
.intel-recent td.num {
  text-align: right;
}
</style>
