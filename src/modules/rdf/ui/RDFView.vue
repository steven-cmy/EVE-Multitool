<template>
  <section class="panel">
    <header class="panel-head">
      <span class="panel-kicker">{{ $t('rdf.kicker') }}</span>
      <h1>{{ $t('rdf.title') }}</h1>
    </header>
    <div class="panel-body rdf-body">
      <n-grid x-gap="12" y-gap="8" cols="2 s:3 m:4 l:6" responsive="screen">
        <n-gi>
          <n-statistic :label="$t('rdf.waves')" :value="waves" tabular-nums>
            <template #suffix> / 100</template>
          </n-statistic>
        </n-gi>
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.total_ehp') }}<sup>*</sup> </template>
            <template #prefix>~</template>
            <n-number-animation
              v-if="Number.isFinite(total_ehp)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="total_ehp"
            />
            <template v-else>-</template>
          </n-statistic></n-gi
        >
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.isk_per_ehp') }}<sup>*</sup> </template>
            <template #prefix>~ ISK</template>
            <n-number-animation
              v-if="Number.isFinite(isk_per_ehp)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="isk_per_ehp"
              :precision="2"
            />
            <template v-else>-</template>
          </n-statistic></n-gi
        >
        <n-gi class="rdf-loot">
          <n-statistic :label="$t('rdf.total_loot')">
            <template #prefix>ISK</template>
            <n-number-animation
              v-if="Number.isFinite(total_loot_value)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="total_loot_value"
              :precision="2"
            />
            <template v-else>-</template>
            <span class="rdd-note">({{ Number.isFinite(total_rdd) ? total_rdd : '-' }})</span>
          </n-statistic></n-gi
        >
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.total_clear_time') }}<sup>*</sup> </template>
            <template #prefix>~</template>
            <n-countdown
              v-if="Number.isFinite(total_clear_time)"
              :duration="total_clear_time * 1000"
              :active="false"
            />
            <template v-else>-</template>
          </n-statistic>
        </n-gi>
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.isk_per_hour') }}<sup>*</sup> </template>
            <template #prefix>~ ISK</template>
            <n-number-animation
              v-if="Number.isFinite(isk_per_hour)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="isk_per_hour"
              :precision="2"
            />
            <template v-else>-</template>
          </n-statistic>
        </n-gi>
      </n-grid>
      <n-grid x-gap="12" y-gap="8" cols="2 s:3 m:4 l:6" responsive="screen">
        <n-gi>
          <n-statistic
            :label="$t('rdf.threat_tier.title')"
            :value="$t(`rdf.threat_tier.${threat_tier}`)"
          >
          </n-statistic
        ></n-gi>
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.wave_ehp') }}<sup>*</sup> </template>
            <template #prefix>~</template>
            <n-number-animation
              v-if="Number.isFinite(wave_ehp)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="wave_ehp"
            />
            <template v-else>-</template>
          </n-statistic></n-gi
        >
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.peak_dps') }}<sup>*</sup> </template>
            <template #prefix>~</template>
            <n-number-animation
              v-if="Number.isFinite(peak_dps)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="peak_dps"
            />
            <template v-else>-</template>
          </n-statistic></n-gi
        >
        <n-gi class="rdf-loot">
          <n-statistic :label="$t('rdf.wave_loot')">
            <template #prefix>ISK</template>
            <n-number-animation
              v-if="Number.isFinite(last_loot_value)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="last_loot_value"
              :precision="2"
            />
            <template v-else>-</template>
            <span class="rdd-note">({{ Number.isFinite(last_rdd) ? last_rdd : '-' }})</span>
          </n-statistic></n-gi
        >
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.wave_clear_time') }}<sup>*</sup> </template>
            <template #prefix>~</template>
            <n-countdown
              v-if="Number.isFinite(wave_clear_time)"
              :duration="wave_clear_time * 1000"
              :active="false"
            />
            <template v-else>-</template>
          </n-statistic>
        </n-gi>
        <n-gi>
          <n-statistic>
            <template #label> {{ $t('rdf.isk_per_tick') }}<sup>*</sup> </template>
            <template #prefix>~ ISK</template>
            <n-number-animation
              v-if="Number.isFinite(isk_per_tick)"
              ref="numberAnimationInstRef"
              :duration="1000"
              show-separator
              :from="0"
              :to="isk_per_tick"
              :precision="2"
            />
            <template v-else>-</template>
          </n-statistic>
        </n-gi>
      </n-grid>
      <n-flex justify="end" align="center"
        ><sup
          ><span class="disclaimer">*{{ $t('rdf.disclaimer') }}</span></sup
        ></n-flex
      >

      <n-flex justify="end" align="center">
        <span class="disclaimer">{{ $t('rdf.buyback_note') }} ({{ $t('rdf.buyback_price') }}:
          {{ formatNumber(rdd_price) }} ISK)</span>
      </n-flex>

      {{ $t('rdf.rampancy') }}
      <n-input-number
        v-model:value="rampancy"
        clearable
        :show-button="false"
        :precision="0"
        :min="0"
      />
      {{ $t('rdf.location.title') }}
      <n-select v-model:value="location_modifier" :options="location_tier" />
      {{ $t('rdf.capital.title') }}
      <n-select v-model:value="capital_modifier" :options="capital_usage" />
      {{ $t('rdf.waves') }}
      <n-slider v-model:value="waves" :min="1" :max="100" :step="1" />
      DPS
      <n-input-number v-model:value="dps" clearable :show-button="false" :precision="0" :min="0" />
      {{ $t('rdf.focus_fire_efficiency') }}
      <n-input-number
        v-model:value="focus_fire_efficiency"
        clearable
        :precision="0"
        :min="0"
        :max="100"
      >
        <template #suffix> % </template></n-input-number
      >

      <n-collapse>
        <n-collapse-item :title="$t('rdf.detail')" name="1">
          <div class="rdf-table-scroll">
            <n-table striped size="small">
              <thead>
                <tr>
                  <th>{{ $t('rdf.waves') }}</th>
                  <th>{{ $t('rdf.total_rdd') }}</th>
                  <th>{{ $t('rdf.wave_rdd') }}</th>
                  <th>{{ $t('rdf.total_loot') }}</th>
                  <th>{{ $t('rdf.wave_loot') }}</th>
                  <th>{{ $t('rdf.wave_ehp') }}</th>
                  <th>{{ $t('rdf.peak_dps') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="wave in 100" :key="wave">
                  <td>{{ wave }}</td>
                  <td>{{ formatNumber(FE * wave * (wave + 1)) }}</td>
                  <td>{{ formatNumber(2 * FE * wave) }}</td>
                  <td><PriceText :value="FE * wave * (wave + 1) * rdd_price" /></td>
                  <td><PriceText :value="2 * FE * wave * rdd_price" /></td>
                  <td>{{ formatNumber(diff_points * wave * ehp_per_dp) }}</td>
                  <td>
                    {{
                      formatNumber(
                        diff_points * dps_per_dp * wave * (location_modifier * capital_modifier),
                      )
                    }}
                  </td>
                </tr>
              </tbody>
            </n-table>
          </div>
        </n-collapse-item>
        <n-collapse-item :title="$t('rdf.shop.title')" name="2">
          <p class="disclaimer">
      {{ $t('help.calc') }}
      <HelpHint :label="$t('help.calc')">{{ $t('rdf.shop.hint') }}</HelpHint>
    </p>
          <div class="rdf-table-scroll">
            <n-table striped size="small">
              <thead>
                <tr>
                  <th>{{ $t('rdf.shop.item') }}</th>
                  <th>{{ $t('rdf.shop.isk') }}</th>
                  <th>{{ $t('rdf.shop.dumps') }}</th>
                  <th>{{ $t('rdf.shop.per_dump') }}</th>
                  <th>{{ $t('rdf.shop.effective') }}</th>
                  <th>{{ $t('rdf.shop.affordable') }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in shopItems" :key="item.name">
                  <td>{{ item.name }}</td>
                  <td>{{ formatNumber(item.isk) }}</td>
                  <td>{{ formatNumber(item.dumps) }}</td>
                  <td>{{ formatNumber(item.isk / item.dumps) }}</td>
                  <td>{{ formatNumber(item.isk + item.dumps * rdd_price) }}</td>
                  <td>{{ formatNumber(Math.floor(total_rdd / item.dumps)) }}</td>
                </tr>
              </tbody>
            </n-table>
          </div>
        </n-collapse-item>
      </n-collapse>
    </div>
  </section>
</template>

<style lang="css" scoped>
.disclaimer {
  font-style: italic;
  color: dimgray;
}

.rdf-table-scroll {
  overflow-x: auto;
}

/* 窄屏：战利品金额位数多，独占一行；数字中间不断行，括号里的 RDD 另起一行 */
@media (max-width: 600px) {
  .rdf-loot {
    grid-column: 1 / -1 !important;
  }
  :deep(.n-statistic-value__content) {
    white-space: nowrap;
  }
  .rdd-note {
    display: block;
    font-size: var(--t-base);
  }
}
</style>

<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import type { NumberAnimationInst } from 'naive-ui';
import PriceText from '@/shared/price/PriceText.vue';
import { computed, ref } from 'vue';

import { useI18n } from 'vue-i18n';

const numberAnimationInstRef = ref<NumberAnimationInst | null>(null);
const { t } = useI18n();

/**
 * 数据来源：社区整理的 Rampant Drone Fabricator 数据表（Google Sheets）。
 * 每个难度点每波的预期 EHP 为 4525、基础 DPS 为 159.5
 * （表中第 1 波 Critical 为 36,200 / 1,276，除以 8 个难度点）。
 * 每波掉落的 Rampant Data = 2 × FE × 波数，FE = 站点层级基数 × 难度点。
 */
const dps_per_dp = 159.5;
const ehp_per_dp = 4525;
const wave_interval = 20;
const focus_fire_efficiency = ref<number | null>(100);
/**
 * Data Dump 的系统回收价：固定、无限量，不受市场深度影响。
 * 依据（游戏内观察）：这是 NPC 收单，买单剩余时间显示 365 天，玩家买单最长只能挂 90 天；
 * 买单被吃完会立即刷新。网上资料只给出 200K ISK 的参考价，没有明确写回收机制。
 */
const rdd_price = 200000;

/** 游戏内 Data Dump 商店（截图）：每件需要的 ISK 与 Rampancy Data Dump 数量 */
const shopItems = [
  { name: 'Radical Drone Link Augmentor Mutaplasmid', isk: 30_000_000, dumps: 300 },
  { name: 'Hybrid Drone Specialization', isk: 30_000_000, dumps: 300 },
  { name: 'Radical Drone Navigation Computer Mutaplasmid', isk: 45_000_000, dumps: 450 },
  { name: 'Radical Omnidirectional Tracking Enhancer Mutaplasmid', isk: 45_000_000, dumps: 450 },
  { name: 'Radical Omnidirectional Tracking Link Mutaplasmid', isk: 60_000_000, dumps: 600 },
];

const location_tier = [
  {
    label: t('rdf.location.low'),
    value: 0.9,
  },
  {
    label: t('rdf.location.mid'),
    value: 1,
  },
  {
    label: t('rdf.location.high'),
    value: 1.1,
  },
];
const capital_usage = [
  {
    label: t('rdf.capital.none'),
    value: 1,
  },
  {
    label: t('rdf.capital.t1carrier'),
    value: 1.4,
  },
  {
    label: t('rdf.capital.other'),
    value: 2,
  },
];

/** 输入没填全时结果是 NaN / Infinity，表格里显示 - */
const formatNumber = (value: number) =>
  Number.isFinite(value) ? new Intl.NumberFormat().format(value) : '-';

const rampancy = ref<number | null>();
const location_modifier = ref();
const capital_modifier = ref(1);
const threat_tier = computed(() => {
  if (typeof rampancy.value !== 'number') {
    return NaN;
  } else if (rampancy.value < 12) {
    return 0;
  } else if (rampancy.value < 36) {
    return 1;
  } else if (rampancy.value < 72) {
    return 2;
  } else {
    return 3;
  }
});
/** 站点层级的 FE 基数：低 2、中 2.5、高 3（表中箭头后的新值） */
const location_fe_base = computed(() => {
  if (location_modifier.value > 1) {
    return 3;
  } else if (location_modifier.value < 1) {
    return 2;
  } else {
    return 2.5;
  }
});
const diff_points = computed(() => {
  return Math.pow(2, threat_tier.value);
});
const FE = computed(() => {
  return diff_points.value * location_fe_base.value;
});
const waves = ref(100);
const peak_dps = computed(() => {
  return (
    diff_points.value *
    dps_per_dp *
    waves.value *
    (location_modifier.value * capital_modifier.value)
  );
});
const wave_ehp = computed(() => {
  return diff_points.value * waves.value * ehp_per_dp;
});
const total_ehp = computed(() => {
  return (diff_points.value * waves.value * (waves.value + 1) * ehp_per_dp) / 2;
});
const last_rdd = computed(() => {
  return 2 * FE.value * waves.value;
});
const total_rdd = computed(() => {
  return FE.value * waves.value * (waves.value + 1);
});
const last_loot_value = computed(() => {
  return last_rdd.value * rdd_price;
});
const total_loot_value = computed(() => {
  return total_rdd.value * rdd_price;
});
const isk_per_ehp = computed(() => {
  return total_loot_value.value / total_ehp.value;
});
const isk_per_hour = computed(() => {
  return total_loot_value.value / (total_clear_time.value / 3600);
});
const isk_per_tick = computed(() => {
  return isk_per_hour.value / 3;
});
const dps = ref<number | null>();
/** 实际打到目标上的 DPS；DPS 或集火效率留空、为 0 时没法算清场时间 */
const effective_dps = computed(() => {
  const value = (dps.value ?? 0) * ((focus_fire_efficiency.value ?? 0) / 100);
  return value > 0 ? value : NaN;
});
const wave_clear_time = computed(() => {
  return wave_ehp.value / effective_dps.value;
});
const total_clear_time = computed(() => {
  return total_ehp.value / effective_dps.value + wave_interval * waves.value;
});
</script>
