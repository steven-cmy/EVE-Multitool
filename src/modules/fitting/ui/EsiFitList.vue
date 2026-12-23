<template>
  <section v-if="!wanted || groups.some((group) => group.ships.length > 0)" class="ef">
    <h4 class="ef-heading">{{ i18n.t('fitting.character.heading') }}</h4>
    <div v-if="sections.length === 0" class="ef-note">
      <p>{{ i18n.t('fitting.character.login') }}</p>
      <SSOLogin size="small" :scope="[...DEFAULT_SCOPES, SCOPE_FITTINGS_READ].join(' ')" />
    </div>

    <template v-for="{ section, ships, count } in groups" :key="section.id">
      <div v-if="!wanted || ships.length > 0" class="ef-character">
        <button
          type="button"
          class="ef-row is-character"
          :aria-expanded="isOpen(`c${section.id}`, true)"
          @click="toggle(`c${section.id}`, true)"
        >
          <span class="ef-caret" :class="{ 'is-open': isOpen(`c${section.id}`, true) }">▸</span>
          <span class="ef-name">{{ section.name }}</span>
          <span v-if="section.list" class="ef-count num">{{ count }}</span>
        </button>
        <button
          v-if="section.canRead"
          type="button"
          class="ef-icon-btn ef-refresh"
          :disabled="section.loading"
          :title="`${i18n.t('fitting.character.refresh')} · ${i18n.t('fitting.character.cacheNote')}`"
          :aria-label="i18n.t('fitting.character.refresh')"
          @click="emit('refresh', section.id)"
        >
          ⟳
        </button>
      </div>

      <template v-if="isOpen(`c${section.id}`, true)">
        <template v-if="!wanted">
          <p v-if="section.needsLogin" class="ef-note is-error">
            {{ i18n.t('fitting.character.needsLogin') }}
            <RouterLink :to="grantRoute(section)">{{ i18n.t('sso.relogin') }}</RouterLink>
          </p>
          <p v-else-if="!section.canRead" class="ef-note">
            {{ i18n.t('fitting.character.needRead') }}
            <RouterLink class="ef-grant-read" :to="grantRoute(section, [SCOPE_FITTINGS_READ])">{{
              i18n.t('character.grant')
            }}</RouterLink>
          </p>
          <p v-else-if="section.error" class="ef-note is-error">{{ section.error }}</p>
          <p v-else-if="!section.list" class="ef-note">{{ i18n.t('fitting.browser.loading') }}</p>
          <p v-else-if="count === 0" class="ef-note">{{ i18n.t('fitting.character.empty') }}</p>
        </template>

        <template v-for="ship in ships" :key="ship.typeID">
          <button
            type="button"
            class="ef-row is-ship"
            :aria-expanded="isOpen(`s${section.id}:${ship.typeID}`, false)"
            @click="toggle(`s${section.id}:${ship.typeID}`, false)"
          >
            <span
              class="ef-caret"
              :class="{ 'is-open': isOpen(`s${section.id}:${ship.typeID}`, false) }"
              >▸</span
            >
            <TypeImage class="ef-icon" :typeid="ship.typeID" />
            <span class="ef-name">{{ ship.name }}</span>
            <span class="ef-count num">{{ ship.fittings.length }}</span>
          </button>
          <template v-if="isOpen(`s${section.id}:${ship.typeID}`, false)">
            <div v-for="fitting in ship.fittings" :key="fitting.fitting_id" class="ef-fit">
              <button
                type="button"
                class="ef-row ef-open"
                :class="{ 'is-active': isActive(section.id, fitting.fitting_id) }"
                :title="fitting.name"
                :disabled="busy"
                @click="emit('open', section.id, fitting)"
              >
                <span class="ef-name">{{ fitting.name }}</span>
              </button>
              <button
                v-if="section.canWrite"
                type="button"
                class="ef-icon-btn ef-remove"
                :disabled="busy"
                :title="i18n.t('fitting.character.remove')"
                :aria-label="`${i18n.t('fitting.character.remove')} ${fitting.name}`"
                @click="emit('remove', section.id, fitting.fitting_id, fitting.name)"
              >
                ×
              </button>
            </div>
          </template>
        </template>
      </template>
    </template>
    <p v-if="!wanted" class="ef-note">{{ i18n.t('fitting.character.corpNote') }}</p>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import type { EsiFitting } from '@/core/esi/fittings';
import { DEFAULT_SCOPES, SCOPE_FITTINGS_READ } from '@/core/esi/scopes';
import { grantRoute } from '@/modules/fitting/ui/esiGrant';
import type { EsiFitLink } from '@/modules/fitting/ui/useFitBase';
import type { EsiFitSection } from '@/modules/fitting/ui/useFitEsi';
import TypeImage from '@/shared/type/TypeImage.vue';
import SSOLogin from '@/shared/ui/SSOLogin.vue';

/** 左侧列表里的游戏内装配：角色 → 舰船 → 装配，点开就编辑 */

const props = defineProps<{
  sections: EsiFitSection[];
  /** 左侧搜索框的内容：匹配装配名或舰船名，匹配到的全部展开 */
  query?: string;
  /** 当前标签页对应的游戏内装配 */
  link?: EsiFitLink;
  busy: boolean;
  typeName: (typeID: number) => string;
}>();
const emit = defineEmits<{
  open: [characterId: number, fitting: EsiFitting];
  remove: [characterId: number, fittingId: number, name: string];
  refresh: [characterId: number];
}>();

const i18n = useI18n();
const wanted = computed(() => (props.query ?? '').trim().toLowerCase());

const groups = computed(() =>
  props.sections.map((section) => {
    const ships = new Map<number, { typeID: number; name: string; fittings: EsiFitting[] }>();
    for (const fitting of section.list ?? []) {
      const typeID = fitting.ship_type_id;
      const ship = ships.get(typeID) ?? { typeID, name: props.typeName(typeID), fittings: [] };
      if (
        !wanted.value ||
        fitting.name.toLowerCase().includes(wanted.value) ||
        ship.name.toLowerCase().includes(wanted.value)
      ) {
        ship.fittings.push(fitting);
        ships.set(typeID, ship);
      }
    }
    return {
      section,
      count: section.list?.length ?? 0,
      ships: [...ships.values()]
        .map((ship) => ({
          ...ship,
          fittings: ship.fittings.sort((a, b) => a.name.localeCompare(b.name)),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }),
);

/** 用户点过的展开状态；没点过的用默认值（角色展开，舰船收起） */
const toggled = ref<Record<string, boolean>>({});
const isOpen = (key: string, initial: boolean) =>
  Boolean(wanted.value) || (toggled.value[key] ?? initial);
const toggle = (key: string, initial: boolean) => {
  toggled.value[key] = !(toggled.value[key] ?? initial);
};

const isActive = (characterId: number, fittingId: number) =>
  props.link?.characterId === characterId && props.link.fittingId === fittingId;

// 切到某个装配时展开它所在的舰船
const activeShip = computed(() => {
  const list = props.sections.find((entry) => entry.id === props.link?.characterId)?.list;
  const ship = list?.find((entry) => entry.fitting_id === props.link?.fittingId)?.ship_type_id;
  return ship === undefined ? undefined : `s${props.link!.characterId}:${ship}`;
});
watch(
  activeShip,
  (key) => {
    if (key) {
      toggled.value[key] = true;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.ef {
  text-align: left;
}

.ef p {
  margin: 0;
}

.ef-heading {
  margin: 0;
  padding: var(--s4) var(--s4) var(--s2);
  color: var(--muted);
  font-size: var(--t-sm);
  font-weight: inherit;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.ef .ef-note {
  padding: var(--s2) var(--s4);
  color: var(--muted);
  font-size: var(--t-sm);
}

.ef .ef-note.is-error {
  color: var(--danger);
}

.ef-character,
.ef-fit {
  display: flex;
  align-items: center;
}

.ef-row {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--s3);
  width: 100%;
  min-width: 0;
  min-height: 28px;
  padding: 3px 8px;
  border: 0;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: var(--t-md);
  text-align: left;
  cursor: pointer;
}

.ef-row.is-ship {
  padding-left: 22px;
}

.ef-row.ef-open {
  padding-left: 42px;
  color: var(--text-soft);
}

.ef-row:hover,
.ef-row:focus-visible {
  background: var(--row-hover);
  color: var(--text);
  outline: none;
}

.ef-row.is-active {
  background: rgba(94, 82, 48, 0.35);
  color: #f2e9c9;
}

.ef-caret {
  flex: none;
  width: 10px;
  color: var(--muted);
  font-size: var(--t-sm);
  transition: transform 0.12s var(--ease);
}

.ef-caret.is-open {
  transform: rotate(90deg);
}

.ef-icon {
  flex: none;
  width: 22px;
  height: 22px;
}

.ef-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ef-count {
  margin-left: auto;
  color: var(--muted);
  font-size: var(--t-sm);
}

.ef-icon-btn {
  flex: none;
  width: 28px;
  min-height: 28px;
  border: 0;
  background: transparent;
  color: var(--muted);
  font-size: var(--t-base);
  cursor: pointer;
}

.ef-icon-btn:hover:not(:disabled) {
  color: var(--text);
}

.ef-remove:hover:not(:disabled) {
  color: var(--danger);
}

.ef-icon-btn:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
