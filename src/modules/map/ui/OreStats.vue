<template>
  <div>
    <h3 v-if="!untitled">{{ $t('map.modes.ore') }}</h3>
    <p v-if="failed" role="alert" class="muted">{{ $t('map.ore.failed') }}</p>
    <n-spin v-else-if="!rows" size="small" />
    <BusyArea v-else :busy="busy">
      <p v-if="!rows.length" class="muted">{{ $t('map.ore.none') }}</p>
      <ul v-else class="ores">
        <li v-for="row in rows" :key="row.typeID">
          <TypeLabel :type-id="row.typeID" :name="row.name" />
          <span class="num">× {{ formatQuantity(row.count, locale) }}</span>
        </li>
      </ul>
    </BusyArea>
    <p class="muted note">
      {{ $t('map.ore.short')
      }}<HelpHint :label="$t('help.about')">{{ $t('map.ore.note') }}</HelpHint>
    </p>
  </div>
</template>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { pickLocale } from '@/core/sde/locale';
import { getType } from '@/core/sde/queries';
import { formatQuantity } from '@/shared/price/format';
import BusyArea from '@/shared/settled/BusyArea.vue';
import TypeLabel from '@/shared/type/TypeLabel.vue';
import { loadBeltOres, loadSystemOres, ORE_KEYS, ORES } from '../domain/ores';

/** 一个星系的矿石（按种类合计），或一条小行星带的矿石（分到 II、III 级） */
const props = defineProps<{
  kind: 'system' | 'belt';
  id: number;
  lang: string;
  /** 外面已经写了“矿石” */
  untitled?: boolean;
}>();
const { locale } = useI18n();

const rows = shallowRef<{ typeID: number; name: string; count: number }[]>();
const failed = ref(false);
const busy = ref(false);

/** 分组用它的基础矿石代表 */
const typeOfGroup = new Map<number, number>(ORE_KEYS.map((key) => ORES[key]));

let latest = 0;
watch(
  () => [props.kind, props.id, props.lang] as const,
  async ([kind, id, lang]) => {
    const ticket = ++latest;
    failed.value = false;
    busy.value = true;
    try {
      const all = await (kind === 'belt' ? loadBeltOres() : loadSystemOres());
      const named = await Promise.all(
        [...(all.get(id) ?? [])].map(async ([ore, count]) => {
          const typeID = kind === 'belt' ? ore : (typeOfGroup.get(ore) ?? 0);
          const type = await getType(typeID).catch(() => undefined);
          return { typeID, name: pickLocale(type?.name, lang) || String(typeID), count };
        }),
      );
      // 等的时候又选了别的：不能盖掉新的
      if (ticket === latest) rows.value = named.sort((a, b) => b.count - a.count);
    } catch {
      if (ticket === latest) failed.value = true;
    } finally {
      if (ticket === latest) busy.value = false;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.ores {
  list-style: none;
  padding: 0;
  margin: 0;
}
.ores li {
  display: flex;
  justify-content: space-between;
  gap: var(--s2);
  padding: 2px 0;
}
.muted {
  color: var(--muted);
}
.note {
  font-size: var(--t-sm);
}
</style>
