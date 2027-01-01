<script setup lang="ts">
import HelpHint from '@/shared/ui/HelpHint.vue';
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import MarketOptions from '@/shared/market/MarketOptions.vue';
import PiColonies from '@/modules/pi/ui/PiColonies.vue';
import PiExtractor from '@/modules/pi/ui/PiExtractor.vue';
import PiPlanets from '@/modules/pi/ui/PiPlanets.vue';
import PiRecipe from '@/modules/pi/ui/PiRecipe.vue';
import PiSkills from '@/modules/pi/ui/PiSkills.vue';
import { usePiGraph, usePiSkills } from '@/modules/pi/store/usePi';
import { parseSupplyRequest, type SupplyRequest } from '@/modules/industry';
import { usePriceBasis } from '@/shared/market/usePriceBasis';
import { PI_TABS, piSetup, type PiTab } from '@/shared/planetary/setup';

const route = useRoute();
const router = useRouter();
const setup = piSetup();
const { graph, error, nameOf } = usePiGraph();
const { derived } = usePiSkills();
const basis = usePriceBasis('pi-price-basis', 'buyFivePercent');
const showSkills = ref(false);

/** 从星系内地图带过来的星系：星球导向页载入它的行星 */
const incoming = ref<number>();
/** 生产计划要的材料：算多久能产够，再带回去 */
const request = ref<SupplyRequest>();
/** 默认按这么多天产够 */
const REQUEST_DAYS = 7;
/** 计划里每一级选了买还是自己产，照着设 */
const applyLevels = () => {
  const make = request.value?.make;
  if (!make || !graph.value) return;
  const modes = { ...setup.modes };
  const walk = (typeID: number) => {
    for (const input of graph.value!.byOutput.get(typeID)?.inputs ?? []) {
      modes[input.typeID] = make.includes(input.typeID) ? 'make' : 'buy';
      walk(input.typeID);
    }
  };
  walk(request.value!.typeID);
  setup.modes = modes;
};
watch(graph, applyLevels);
// 链接参数：?target=<物品 id> 预选产物（物品详情页的入口用），?tab= 选页签，?system=<星系 id> 载入这个星系的行星
const applyQuery = () => {
  const target = Number(route.query.target);
  if (Number.isInteger(target) && target > 0) {
    setup.target = target;
    setup.tab = 'recipe';
    request.value = parseSupplyRequest(route.query);
    setup.rate = request.value ? request.value.need / (REQUEST_DAYS * 24) : undefined;
    applyLevels();
  }
  const tab = route.query.tab;
  if (typeof tab === 'string' && PI_TABS.includes(tab as PiTab)) setup.tab = tab as PiTab;
  const system = Number(route.query.system);
  if (Number.isInteger(system) && system > 0) {
    setup.systemId = system;
    setup.rangeValue = 0;
    setup.tab = 'planet';
    incoming.value = system;
    // 只载入一次：留在地址里的话，刷新会盖掉之后手改的数量
    void router.replace({ query: {} });
  }
};
onMounted(applyQuery);
watch(() => route.query, applyQuery);

const openRecipe = (typeID: number) => {
  setup.target = typeID;
  setup.rate = undefined;
  setup.tab = 'recipe';
  void router.replace({ query: {} });
};
</script>

<template>
  <section class="panel">
    <header class="panel-head">
      <div class="pi-titles">
        <span class="panel-kicker">{{ $t('pi.kicker') }}</span>
        <h1>
          {{ $t('pi.title') }}
          <HelpHint :label="$t('help.about')">{{ $t('pi.subtitle') }}</HelpHint>
        </h1>
      </div>
    </header>
    <div class="panel-body pi-body">
      <n-alert v-if="error" type="error" :title="$t('types.loadFailed')">{{ error }}</n-alert>
      <n-skeleton v-else-if="!graph" text :repeat="3" />
      <template v-else>
        <n-radio-group v-model:value="setup.tab" size="small" class="pi-tabs">
          <n-radio-button value="recipe">{{ $t('pi.tabs.recipe') }}</n-radio-button>
          <n-radio-button value="planet">{{ $t('pi.tabs.planet') }}</n-radio-button>
          <n-radio-button value="colonies">{{ $t('pi.tabs.colonies') }}</n-radio-button>
          <n-radio-button value="extractor">{{ $t('pi.tabs.extractor') }}</n-radio-button>
        </n-radio-group>

        <MarketOptions v-model="basis" />
        <p class="pi-note">
          {{ $t('help.calc') }}
          <HelpHint :label="$t('help.calc')">{{ $t('market.fivePercentNote') }}</HelpHint>
        </p>

        <n-collapse
          :default-expanded-names="[]"
          @update:expanded-names="(names: string[]) => (showSkills = names.length > 0)"
        >
          <n-collapse-item :title="$t('pi.skills.title')" name="skills">
            <PiSkills :name-of="nameOf" />
          </n-collapse-item>
        </n-collapse>

        <PiRecipe
          v-if="setup.tab === 'recipe'"
          :graph="graph"
          :name-of="nameOf"
          :basis="basis"
          :customs="derived.customs"
          :cc-level="derived.ccLevel"
          :colony-limit="derived.colonies"
          :request="request"
        />
        <PiPlanets
          v-else-if="setup.tab === 'planet'"
          :graph="graph"
          :name-of="nameOf"
          :max-colonies="derived.colonies"
          :range-ly="derived.rangeLy"
          :load="incoming"
          @loaded="incoming = undefined"
          @open="openRecipe"
        />
        <PiColonies
          v-else-if="setup.tab === 'colonies'"
          :graph="graph"
          :name-of="nameOf"
          :basis="basis"
        />
        <PiExtractor v-else />
        <p class="pi-note">
          {{ $t('pi.sourcesShort') }}
          <HelpHint :label="$t('help.sources')">{{ $t('pi.sources') }}</HelpHint>
        </p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.pi-titles {
  display: flex;
  flex-direction: column;
  gap: var(--s2);
  min-width: 0;
}
.pi-titles h1 {
  font-size: var(--t-xl);
}
.panel-sub {
  max-width: 80ch;
}
.pi-body {
  display: flex;
  flex-direction: column;
  gap: var(--s4);
  min-width: 0;
}
.pi-note {
  margin: 0;
  font-size: var(--t-sm);
  color: var(--muted);
}
</style>
