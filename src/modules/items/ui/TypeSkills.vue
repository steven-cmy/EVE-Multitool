<template>
  <n-spin v-if="loading && rows.length === 0" size="small" />
  <div v-else-if="rows.length > 0" class="skill-tree">
    <p v-if="sourceLabel" class="skill-source">{{ sourceLabel }}</p>
    <ul class="skill-list">
      <li
        v-for="row in rows"
        :key="row.key"
        class="skill-node"
        :class="{ 'skill-met': row.met === true, 'skill-unmet': row.met === false }"
        :style="{ paddingLeft: `${row.depth * 20}px` }"
      >
        <span v-if="row.depth > 0" class="skill-branch" aria-hidden="true" />
        <span v-if="row.met !== undefined" class="skill-state" :title="stateTitle(row)">
          <n-icon size="14"><Check v-if="row.met" /><X v-else /></n-icon>
        </span>
        <RouterLink
          :to="{ name: 'types-showinfo', params: { typeid: row.skillID } }"
          class="skill-name"
        >
          {{ row.name }}<TypeIdTag :type-id="row.skillID" />
        </RouterLink>
        <span class="skill-level num">
          <template v-if="row.trained !== undefined">
            {{
              i18n.t('types.skillTree.progress', {
                current: romanOrZero(row.trained),
                required: row.levelLabel,
              })
            }}
          </template>
          <template v-else>{{ row.levelLabel }}</template>
        </span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { Check, X } from '@vicons/tabler';
import {
  getRequiredSkills,
  getType,
  getTypeDogma,
  pickLocale,
  type SdeTypeDogma,
} from '@/core/sde';
import { romanLevel } from '@/core/sde/format';
import { skillLevels } from '@/core/esi/characterData';
import TypeIdTag from '@/shared/type/TypeIdTag.vue';
import { useCharacterStore } from '@/modules/character';
import { useLanguageStore } from '@/core/settings/LanguageStore';
import { useTokenStore } from '@/core/sso/TokenStore';

/** 完全展开的技能需求树（递归前置技能）；登录后对照 ESI 角色技能显示进度 */
const props = defineProps<{ dogma?: SdeTypeDogma }>();

const MAX_DEPTH = 12;

const i18n = useI18n();
const langStore = useLanguageStore();
const tokenStore = useTokenStore();
const characterStore = useCharacterStore();
const lang = computed(() => langStore.getShortLocale() ?? 'en');

interface TreeNode {
  key: string;
  skillID: number;
  level: number;
  depth: number;
}

const nodes = ref<TreeNode[]>([]);
const loading = ref(false);
const names = ref<Map<number, string>>(new Map());

const dogmaCache = new Map<number, Promise<SdeTypeDogma | undefined>>();
const dogmaOf = (id: number) => {
  let entry = dogmaCache.get(id);
  if (!entry) {
    entry = getTypeDogma(id).catch(() => undefined);
    dogmaCache.set(id, entry);
  }
  return entry;
};

/** 同层并发取前置技能的 dogma（有缓存），再按原顺序展开成先序列表 */
const expand = async (
  dogma: SdeTypeDogma | undefined,
  depth: number,
  path: number[],
  prefix: string,
): Promise<TreeNode[]> => {
  const skills = getRequiredSkills(dogma)
    .map((skill, index) => ({ skill, index }))
    .filter(({ skill }) => !path.includes(skill.skillID));
  const subtrees = await Promise.all(
    skills.map(async ({ skill, index }) => {
      const key = `${prefix}/${index}:${skill.skillID}`;
      const node: TreeNode = { key, skillID: skill.skillID, level: skill.level, depth };
      if (depth >= MAX_DEPTH) {
        return [node];
      }
      const children = await expand(await dogmaOf(skill.skillID), depth + 1, [...path, skill.skillID], key);
      return [node, ...children];
    }),
  );
  return subtrees.flat();
};

let runId = 0;
const build = async () => {
  const run = ++runId;
  loading.value = true;
  const out = await expand(props.dogma, 0, [], '');
  const ids = [...new Set(out.map((node) => node.skillID))];
  const types = await Promise.all(ids.map((id) => getType(id).catch(() => undefined)));
  if (run !== runId) {
    return;
  }
  names.value = new Map(
    types
      .filter((type): type is NonNullable<typeof type> => Boolean(type))
      .map((type) => [type.typeID, pickLocale(type.name, lang.value)]),
  );
  nodes.value = out;
  loading.value = false;
};

watch(
  [() => props.dogma, lang],
  () => {
    void build();
  },
  { immediate: true },
);

// ---- 角色技能：先读本机已存数据，没有时按限流规则请求一次 ESI ----
const activeId = computed(() => tokenStore.activeId ?? undefined);
const esiSkills = computed(() =>
  activeId.value ? characterStore.data[activeId.value]?.skills : undefined,
);
const levels = computed(() => (esiSkills.value ? skillLevels(esiSkills.value) : undefined));

watch(
  activeId,
  async (id) => {
    if (!id) {
      return;
    }
    if (!characterStore.loaded.has(id)) {
      await characterStore.load(id);
    }
    if (!characterStore.data[id]?.skills) {
      await characterStore.refresh(id, 'skills');
    }
  },
  { immediate: true },
);

const sourceLabel = computed(() => {
  const name = tokenStore.activeCharacter?.name;
  if (!levels.value || !name) {
    return '';
  }
  return `${i18n.t('reprocess.sourceEsi')} · ${name}`;
});

const romanOrZero = (level: number) => (level > 0 ? romanLevel(level) : '0');

const rows = computed(() =>
  nodes.value.map((node) => {
    const trained = levels.value ? (levels.value[node.skillID] ?? 0) : undefined;
    return {
      key: node.key,
      skillID: node.skillID,
      depth: node.depth,
      levelLabel: romanLevel(node.level),
      name: names.value.get(node.skillID) ?? String(node.skillID),
      trained,
      met: trained === undefined ? undefined : trained >= node.level,
    };
  }),
);

const stateTitle = (row: { met?: boolean }) =>
  row.met ? i18n.t('types.skillTree.met') : i18n.t('types.skillTree.unmet');
</script>

<style scoped>
.skill-source {
  margin: 0 0 var(--s3);
  color: var(--muted);
  font-size: 0.85em;
}

.skill-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.skill-node {
  display: flex;
  align-items: center;
  gap: var(--s3);
  min-width: 0;
  padding-top: var(--s2);
  padding-bottom: var(--s2);
  border-bottom: 1px solid var(--line-soft);
}

.skill-branch {
  flex: none;
  width: 10px;
  height: 10px;
  margin-top: -6px;
  border-left: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}

.skill-state {
  display: inline-flex;
  flex: none;
}

.skill-met .skill-state {
  color: var(--ok, #3fb950);
}

.skill-unmet .skill-state,
.skill-unmet .skill-level {
  color: var(--danger, #f85149);
}

.skill-name {
  min-width: 0;
  flex: 1;
  color: var(--text);
  text-decoration: none;
  overflow-wrap: anywhere;
}

.skill-name:hover {
  color: var(--accent);
}

.skill-level {
  flex: none;
  color: var(--muted);
}
</style>
