<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { TRADE_HUBS } from '@/api/market/hubs';
import { useHubOptions } from '@/composables/useHubOptions';
import { useProfileStore } from '@/stores/ProfileStore';
import { ADVANCED_INDUSTRY_SKILL_TYPE_ID, INDUSTRY_SKILL_TYPE_ID } from '@/tools/industry/constants';
import { ACCOUNTING_SKILL_TYPE_ID, BROKER_RELATIONS_SKILL_TYPE_ID } from '@/tools/industry/plan/profit';
import type { CharacterProfile, PriceProfile, PriceSide } from '@/tools/industry/plan/types';
import { REACTION_SKILL } from '@/tools/reaction/reaction';
import { SCIENCE_SKILL } from '@/tools/blueprints/science';
import TypePicker from '@/components/Type/TypePicker.vue';
import type { SdeSearchRow } from '@/api/sde';

const props = defineProps<{
  show: boolean;
  tab: 'character' | 'price';
  nameOf: (typeID: number) => string;
  /** 槽位技能的 typeID（按名字在 SDE 查到的） */
  slotSkillIds?: number[];
  /** 配方 / 蓝图要求的技能：可以在「其它技能」里单独设等级，用来演示技能不足的角色 */
  relevantSkills?: ReadonlySet<number>;
}>();
const emit = defineEmits<{ 'update:show': [value: boolean]; 'update:tab': [value: 'character' | 'price'] }>();
const i18n = useI18n();
const profiles = useProfileStore();
const { options: hubOptions } = useHubOptions();

// ---- 角色 ----
const BASE_SKILLS = [
  INDUSTRY_SKILL_TYPE_ID,
  ADVANCED_INDUSTRY_SKILL_TYPE_ID,
  REACTION_SKILL.reactions,
  SCIENCE_SKILL.science,
  ACCOUNTING_SKILL_TYPE_ID,
  BROKER_RELATIONS_SKILL_TYPE_ID,
] as const;
const CHARACTER_SKILLS = computed<number[]>(() => [...BASE_SKILLS, ...(props.slotSkillIds ?? [])]);
const characterId = ref(profiles.characters[0]?.id ?? '');
const character = reactive<CharacterProfile>({ id: '', name: '', skills: {}, preset: 'all5', alpha: false, accounting: 0, brokerRelations: 0, source: 'manual' });
const loadCharacter = (id: string) => {
  const found = profiles.characters.find((entry) => entry.id === id);
  if (found) Object.assign(character, JSON.parse(JSON.stringify(found)) as CharacterProfile);
};
// 没填的技能：会计 / 经纪关系取档案里的值，其余手填档案按 V、ESI 档案按 0（与计算口径 profileSkillLevel 一致）
const levelOf = (skillID: number) =>
  character.skills[skillID] ??
  (skillID === ACCOUNTING_SKILL_TYPE_ID ? character.accounting : skillID === BROKER_RELATIONS_SKILL_TYPE_ID ? character.brokerRelations : character.source === 'esi' ? 0 : 5);
const setLevel = (skillID: number, value: number | null) => {
  const level = Math.min(5, Math.max(0, Math.floor(value ?? 0)));
  character.skills = { ...character.skills, [skillID]: level };
  if (skillID === ACCOUNTING_SKILL_TYPE_ID) character.accounting = level;
  if (skillID === BROKER_RELATIONS_SKILL_TYPE_ID) character.brokerRelations = level;
};
// ---- 其它技能（要求技能 / 专精）：没设的手填档案按 V，ESI 档案按实际等级 ----
const extraSkills = computed(() =>
  Object.keys(character.skills)
    .map(Number)
    .filter((id) => !CHARACTER_SKILLS.value.includes(id))
    .sort((a, b) => a - b),
);
const pendingSkill = ref<number | null>(null);
const pickSkill = (row: SdeSearchRow) => {
  pendingSkill.value = null;
  if (!(character.skills[row[0]] !== undefined)) character.skills = { ...character.skills, [row[0]]: 5 };
};
const skillPickable = (row: SdeSearchRow) => props.relevantSkills?.has(row[0]) ?? false;
const removeSkill = (skillID: number) => {
  const next = { ...character.skills };
  delete next[skillID];
  character.skills = next;
};
const saveCharacter = async () => {
  if (!character.name.trim()) character.name = character.id;
  // 手改过就不再是 ESI 来源（下次登录会另生成 ESI 档案，不覆盖手改的）
  if (character.source === 'esi') character.source = 'manual';
  await profiles.upsert('character', JSON.parse(JSON.stringify(character)) as CharacterProfile);
};
const newCharacter = async () => {
  const id = `character-${Date.now().toString(36)}`;
  await profiles.upsert('character', { id, name: i18n.t('plan.profiles.newCharacter'), skills: {}, preset: 'custom', alpha: false, accounting: 0, brokerRelations: 0, source: 'manual' });
  characterId.value = id;
};
const removeCharacter = async () => {
  if (character.id === 'default-character' || character.id.startsWith('esi-')) return;
  await profiles.remove('character', character.id);
  characterId.value = profiles.characters[0]?.id ?? '';
};

// ---- 价格 ----
const priceId = ref(profiles.prices[0]?.id ?? '');
const price = reactive<PriceProfile>({ id: '', name: '', materials: undefined as never, products: undefined as never, overrides: {} });
const loadPrice = (id: string) => {
  const found = profiles.prices.find((entry) => entry.id === id);
  if (found) Object.assign(price, JSON.parse(JSON.stringify(found)) as PriceProfile);
};
watch(
  () => [props.show, characterId.value, priceId.value] as const,
  ([show]) => {
    if (!show) return;
    loadCharacter(characterId.value);
    loadPrice(priceId.value);
  },
  { immediate: true },
);
const hubKeyOf = (side: PriceSide) => TRADE_HUBS.find((hub) => hub.regionId === side.location.regionId && hub.stationId === side.location.stationId)?.key;
const setHub = (side: 'materials' | 'products', key: string) => {
  const hub = TRADE_HUBS.find((entry) => entry.key === key);
  if (hub) price[side] = { ...price[side], location: { regionId: hub.regionId, stationId: hub.stationId } } as never;
};
const setSide = (side: 'materials' | 'products', patch: Partial<PriceSide>) => {
  price[side] = { ...price[side], ...patch } as never;
};
const feePercent = (value: number | undefined) => (value === undefined ? null : value * 100);
const setFee = (key: 'salesTax' | 'brokerFee', value: number | null) => {
  price.products = { ...price.products, [key]: value === null ? undefined : Math.max(0, value / 100) };
};
const savePrice = async () => {
  if (!price.name.trim()) price.name = price.id;
  await profiles.upsert('price', JSON.parse(JSON.stringify(price)) as PriceProfile);
};
const newPrice = async () => {
  const id = `price-${Date.now().toString(36)}`;
  const base = profiles.prices[0];
  await profiles.upsert('price', { ...(base ? (JSON.parse(JSON.stringify(base)) as PriceProfile) : price), id, name: i18n.t('plan.profiles.newPrice'), overrides: {} });
  priceId.value = id;
};
const removePrice = async () => {
  if (price.id === 'default-price') return;
  await profiles.remove('price', price.id);
  priceId.value = profiles.prices[0]?.id ?? '';
};
const hubSelect = computed(() => hubOptions.value);
</script>

<template>
  <n-drawer :show="show" width="min(460px, 100vw)" placement="right" @update:show="(value: boolean) => emit('update:show', value)">
    <n-drawer-content :title="i18n.t('plan.profiles.drawerTitle')" closable>
      <n-tabs :value="tab" size="small" @update:value="(value: 'character' | 'price') => emit('update:tab', value)">
        <n-tab-pane name="character" :tab="i18n.t('plan.profiles.character')">
          <div class="bp-body">
            <div class="bp-row">
              <n-select v-model:value="characterId" :options="profiles.characters.map((c) => ({ value: c.id, label: c.name }))" size="small" style="flex: 1" />
              <n-button size="small" @click="newCharacter">{{ i18n.t('plan.profiles.new') }}</n-button>
            </div>
            <template v-if="character.id">
              <label class="bp-field">
                <span>{{ i18n.t('plan.profiles.name') }}</span>
                <n-input v-model:value="character.name" size="small" />
              </label>
              <label class="bp-field">
                <span>{{ i18n.t('plan.profiles.preset') }}</span>
                <n-radio-group v-model:value="character.preset" size="small">
                  <n-radio-button value="all5">{{ i18n.t('plan.profiles.all5') }}</n-radio-button>
                  <n-radio-button value="all0">{{ i18n.t('plan.profiles.all0') }}</n-radio-button>
                  <n-radio-button value="custom">{{ i18n.t('plan.profiles.custom') }}</n-radio-button>
                </n-radio-group>
              </label>
              <label class="bp-field">
                <span>{{ i18n.t('plan.profiles.alpha') }}</span>
                <n-switch v-model:value="character.alpha" size="small" />
              </label>
              <div v-if="character.preset === 'custom'" class="bp-grid">
                <label v-for="skillID in CHARACTER_SKILLS" :key="skillID" class="bp-field">
                  <span>{{ nameOf(skillID) }}</span>
                  <n-input-number :value="levelOf(skillID)" :min="0" :max="5" :precision="0" size="small" @update:value="(v: number | null) => setLevel(skillID, v)" />
                </label>
              </div>
              <template v-if="character.preset === 'custom'">
                <p class="bp-note">{{ i18n.t('plan.crew.extraSkillsNote') }}</p>
                <div v-for="skillID in extraSkills" :key="skillID" class="bp-row">
                  <span style="flex: 1">{{ nameOf(skillID) }}</span>
                  <n-input-number :value="character.skills[skillID]" :min="0" :max="5" :precision="0" size="small" style="width: 90px" @update:value="(v: number | null) => setLevel(skillID, v)" />
                  <n-button size="small" quaternary @click="removeSkill(skillID)">✕</n-button>
                </div>
                <label class="bp-field">
                  <span>{{ i18n.t('plan.crew.addSkill') }}</span>
                  <TypePicker :value="pendingSkill" :placeholder="i18n.t('plan.crew.addSkillPlaceholder')" :filter="skillPickable" :limit="200" @select="pickSkill" />
                </label>
              </template>
              <p v-else class="bp-note">{{ i18n.t('plan.profiles.presetNote') }}</p>
              <p class="bp-note">{{ i18n.t('plan.profiles.inventionSkillNote') }}</p>
              <div class="bp-row">
                <n-button type="primary" size="small" @click="saveCharacter">{{ i18n.t('plan.profiles.save') }}</n-button>
                <n-button size="small" :disabled="character.id === 'default-character' || character.id.startsWith('esi-')" @click="removeCharacter">{{ i18n.t('plan.profiles.delete') }}</n-button>
              </div>
            </template>
          </div>
        </n-tab-pane>

        <n-tab-pane name="price" :tab="i18n.t('plan.profiles.price')">
          <div class="bp-body">
            <div class="bp-row">
              <n-select v-model:value="priceId" :options="profiles.prices.map((c) => ({ value: c.id, label: c.name }))" size="small" style="flex: 1" />
              <n-button size="small" @click="newPrice">{{ i18n.t('plan.profiles.new') }}</n-button>
            </div>
            <template v-if="price.id && price.materials">
              <label class="bp-field">
                <span>{{ i18n.t('plan.profiles.name') }}</span>
                <n-input v-model:value="price.name" size="small" />
              </label>
              <section v-for="side in (['materials', 'products'] as const)" :key="side" class="bp-card">
                <h3>{{ i18n.t(`plan.profiles.${side}`) }}</h3>
                <div class="bp-row">
                  <label class="bp-field">
                    <span>{{ i18n.t('plan.profiles.hub') }}</span>
                    <n-select :value="hubKeyOf(price[side])" :options="hubSelect" size="small" style="min-width: 140px" @update:value="(v: string) => setHub(side, v)" />
                  </label>
                  <label class="bp-field">
                    <span>{{ i18n.t('plan.profiles.sideLabel') }}</span>
                    <n-radio-group :value="price[side].side" size="small" @update:value="(v: 'sell' | 'buy') => setSide(side, { side: v })">
                      <n-radio-button value="sell">{{ i18n.t('plan.profiles.side.sell') }}</n-radio-button>
                      <n-radio-button value="buy">{{ i18n.t('plan.profiles.side.buy') }}</n-radio-button>
                    </n-radio-group>
                  </label>
                  <label class="bp-field">
                    <span>{{ i18n.t('plan.profiles.methodLabel') }}</span>
                    <n-radio-group :value="price[side].method" size="small" @update:value="(v: 'best' | 'fivePercent') => setSide(side, { method: v })">
                      <n-radio-button value="best">{{ i18n.t('plan.profiles.method.best') }}</n-radio-button>
                      <n-radio-button value="fivePercent">{{ i18n.t('plan.profiles.method.fivePercent') }}</n-radio-button>
                    </n-radio-group>
                  </label>
                </div>
              </section>
              <div class="bp-row">
                <label class="bp-field">
                  <span>{{ i18n.t('plan.profiles.salesTaxOverride') }}</span>
                  <n-input-number :value="feePercent(price.products.salesTax)" :min="0" :max="100" :precision="2" clearable size="small" @update:value="(v: number | null) => setFee('salesTax', v)" />
                </label>
                <label class="bp-field">
                  <span>{{ i18n.t('plan.profiles.brokerOverride') }}</span>
                  <n-input-number :value="feePercent(price.products.brokerFee)" :min="0" :max="100" :precision="2" clearable size="small" @update:value="(v: number | null) => setFee('brokerFee', v)" />
                </label>
              </div>
              <p class="bp-note">{{ i18n.t('plan.profiles.feeNote') }}</p>
              <div class="bp-row">
                <n-button type="primary" size="small" @click="savePrice">{{ i18n.t('plan.profiles.save') }}</n-button>
                <n-button size="small" :disabled="price.id === 'default-price'" @click="removePrice">{{ i18n.t('plan.profiles.delete') }}</n-button>
              </div>
            </template>
          </div>
        </n-tab-pane>
      </n-tabs>
    </n-drawer-content>
  </n-drawer>
</template>
