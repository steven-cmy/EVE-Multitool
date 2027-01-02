<template>
  <div class="options">
    <MarketOptions v-model="basis" />
    <HelpHint :label="$t('dungeon.help')">
      <p>{{ $t('dungeon.mining.source') }}</p>
      <p>{{ $t('dungeon.mining.value') }}</p>
    </HelpHint>
  </div>
  <BusyArea :busy="loading">
    <section v-for="block in blocks" :key="block.key" class="wave" data-test="ores">
      <p v-if="block.title" class="wave-head">
        <strong>{{ block.title }}</strong>
      </p>
      <ul>
        <li v-for="ore in block.ores" :key="ore.typeID" :class="{ on: lit(ore) }" data-test="ore">
          <span class="name">
            <strong>{{ number(ore.ids.length) }} ×</strong>
            <TypeLabel :type-id="ore.typeID" :name="official(ore.name)" />
          </span>
          <HudButton
            v-if="block.room !== undefined"
            :icon="Focus2"
            :label="$t('dungeon.item.showHere', { count: ore.ids.length })"
            data-test="show-ore"
            @click="emit('show', block.room, ore.ids)"
          />
          <span class="figures">
            <template v-if="ore.units">
              <span>{{ $t('dungeon.mining.units', { count: whole(ore.units) }) }}</span>
              <span>{{ cubic(ore.volume) }}</span>
              <PriceText
                v-if="prices.get(ore.typeID)"
                inline
                :value="ore.units * prices.get(ore.typeID)!"
              />
              <span v-else-if="!loading">{{ $t('dungeon.mining.noPrice') }}</span>
            </template>
            <span v-else>{{ $t('dungeon.mining.unknown') }}</span>
          </span>
        </li>
      </ul>
      <OreTotal :ores="block.ores" :prices="prices" :title="block.total" />
    </section>
  </BusyArea>
</template>

<script setup lang="ts">
import { Focus2 } from '@vicons/tabler';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import HudButton from '@/shared/hud/HudButton.vue';
import MarketOptions from '@/shared/market/MarketOptions.vue';
import { useItemPrices } from '@/shared/market/useItemPrices';
import { usePriceBasis } from '@/shared/market/usePriceBasis';
import PriceText from '@/shared/price/PriceText.vue';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import HelpHint from '@/shared/ui/HelpHint.vue';
import { allOres, type Ore, type OreRoom } from '../domain/mining';
import OreTotal from './OreTotal.vue';
import { useDungeonText } from './useDungeons';
import './waves.css';

/** 采集：每一间能采的矿石、冰、气云，几间都有时先列合计 */
const props = defineProps<{
  rooms: readonly OreRoom[];
  /** 只有一间的副本不写第几间 */
  single: boolean;
  /** 图上标着的 */
  picked: readonly number[];
}>();
const emit = defineEmits<{ show: [room: number, ids: number[]] }>();
const { t } = useI18n();
const { cubic, number, official, roomName, whole } = useDungeonText(() => undefined);

const all = computed(() => allOres(props.rooms));
const basis = usePriceBasis('dungeon-mining-price-basis', 'buyBest');
const { prices, loading } = useItemPrices(
  computed(() => all.value.map(({ typeID }) => typeID)),
  basis,
);
const lit = ({ ids }: Ore) => ids.some((id) => props.picked.includes(id));
const blocks = computed(() => [
  ...(props.rooms.length > 1
    ? [
        {
          key: 'all',
          room: undefined,
          title: t('dungeon.rats.total'),
          ores: all.value,
          total: t('dungeon.mining.total'),
        },
      ]
    : []),
  ...props.rooms.map(({ room, ores }) => ({
    key: String(room),
    room,
    title: props.single ? '' : roomName(room),
    ores,
    total: t(props.single ? 'dungeon.mining.total' : 'dungeon.rats.subtotal'),
  })),
]);
</script>

<style scoped>
.options {
  display: flex;
  gap: var(--s2);
  align-items: flex-start;
  margin-bottom: var(--s3);
}
p {
  margin: 0;
}
ul {
  margin: var(--s1) 0 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 var(--s2);
  align-items: center;
  padding: var(--s1);
  border-bottom: 1px solid var(--line);
}
li.on {
  background: var(--accent-soft);
}
.name {
  display: flex;
  gap: var(--s2);
  align-items: center;
}
.figures {
  display: flex;
  flex-wrap: wrap;
  grid-column: 1 / -1;
  gap: 0 var(--s3);
  font-size: var(--t-sm);
  color: var(--text-soft);
}
</style>
