<template>
  <AgentsShell
    section="epic"
    :loading="!data || !arcs"
    :error="data && arcs ? undefined : (error ?? arcsError)"
    @retry="retry"
  >
    <div class="epic-arcs">
      <router-link
        v-for="arc in main"
        :key="arc.id"
        :to="arcRoute(arc)"
        class="epic-arc"
        :class="{ active: arc.id === current?.id }"
        data-test="arc"
      >
        <span>{{ nameOf(arc) }}</span>
        <span v-if="arc.factionID" class="muted">{{ npcEntityName(arc.factionID, lang) }}</span>
      </router-link>
    </div>
    <div v-if="courses.length" class="epic-courses">
      <button
        type="button"
        class="epic-fold"
        :aria-expanded="coursesOpen"
        data-test="courses"
        @click="coursesOpen = !coursesOpen"
      >
        <n-icon :component="coursesOpen ? ChevronDown : ChevronRight" :size="14" />{{
          $t('agents.epic.courses')
        }}
      </button>
      <div v-if="coursesOpen" class="epic-arcs">
        <router-link
          v-for="arc in courses"
          :key="arc.id"
          :to="arcRoute(arc)"
          class="epic-arc"
          :class="{ active: arc.id === current?.id }"
          data-test="course"
          >{{ nameOf(arc) }}</router-link
        >
      </div>
    </div>

    <template v-if="current">
      <header class="epic-head">
        <h2>{{ nameOf(current) }}</h2>
        <p class="muted">{{ facts }}</p>
      </header>
      <div v-for="(row, index) in rows" :key="`${current.id}-${index}`" class="epic-row">
        <section
          v-for="segment in row"
          :id="partID(segment.number)"
          :key="segment.number"
          class="epic-part"
          :class="{ lit: lit === segment.number }"
          data-test="part"
        >
          <h3 v-if="segments.length > 1">
            {{ $t('agents.epic.part', { number: segment.number }) }}
          </h3>
          <ol>
            <EpicStep
              v-for="step in segment.steps"
              :key="step.id"
              :step="step"
              :agent="data?.byID.get(step.agentID)"
            />
          </ol>
          <p class="epic-next">
            <template v-if="segment.next.length">
              <span>{{
                $t(segment.next.length > 1 ? 'agents.epic.choose' : 'agents.epic.next') + colon
              }}</span>
              <button v-for="next in segment.next" :key="next" type="button" @click="goTo(next)">
                {{ $t('agents.epic.part', { number: next }) }}
              </button>
            </template>
            <template v-else>{{ $t('agents.epic.end') }}</template>
          </p>
        </section>
      </div>
    </template>
  </AgentsShell>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import { ChevronDown, ChevronRight } from '@vicons/tabler';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { pickLocale } from '@/core/sde/locale';
import { npcEntityName } from '@/core/sde/npcNames';
import { arcSegments, type ArcSegment, type EpicArc } from '../domain/arcs';
import { loadEpicArcs } from '../domain/load';
import AgentsShell from './AgentsShell.vue';
import EpicStep from './EpicStep.vue';
import { useAgents } from './useAgents';
import { keepOnBack } from '@/shared/back/pageMemory';

const { t, locale } = useI18n();
const route = useRoute();
const { data, error, load, lang } = useAgents();

const arcs = shallowRef<EpicArc[]>();
const arcsError = ref<string>();
const loadArcs = async () => {
  arcsError.value = undefined;
  try {
    arcs.value = await loadEpicArcs();
  } catch (reason) {
    arcsError.value = (reason as Error).message;
  }
};
void loadArcs();
const retry = () => {
  if (!data.value) void load();
  if (!arcs.value) void loadArcs();
};

/** 新飞行员课程没有势力 */
const main = computed(() => (arcs.value ?? []).filter((arc) => arc.factionID));
const courses = computed(() => (arcs.value ?? []).filter((arc) => !arc.factionID));
/** 网址没写或认不出时是第一条 */
const current = computed(
  () => arcs.value?.find(({ id }) => id === Number(route.params.arc)) ?? main.value[0],
);
/** 用户自己收起、展开过就照他的；否则打开的是课程时展开 */
const folded = ref<boolean>();
keepOnBack('epic.folded', folded);
const coursesOpen = computed({
  get: () => folded.value ?? (!!current.value && !current.value.factionID),
  set: (open) => (folded.value = open),
});

const nameOf = (arc: EpicArc) => pickLocale(arc.name, lang.value);
const arcRoute = (arc: EpicArc) => ({ name: 'agents-epic', params: { arc: arc.id } });
const facts = computed(() => {
  const arc = current.value;
  if (!arc) return '';
  return [
    npcEntityName(arc.factionID, lang.value),
    t('agents.epic.steps', { count: arc.steps.length }),
    arc.restartDays && t('agents.epic.restart', { days: arc.restartDays }),
  ]
    .filter(Boolean)
    .join(' · ');
});

const segments = computed(() => (current.value ? arcSegments(current.value) : []));
/** 同一行的段并排 */
const rows = computed(() => {
  const out: ArcSegment[][] = [];
  for (const segment of segments.value) (out[segment.row] ??= []).push(segment);
  return out;
});

const COLONS: Record<string, string> = { zh: '：', ja: '：', fr: ' : ' };
const colon = computed(() => COLONS[locale.value.split('-')[0]!] ?? ': ');

const partID = (number: number) => `epic-part-${number}`;
/** 刚跳到的那一段，亮一下 */
const lit = ref<number>();
const LIT_MS = 1500;
let timer: ReturnType<typeof setTimeout> | undefined;
const goTo = (number: number) => {
  document.getElementById(partID(number))?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  clearTimeout(timer);
  lit.value = number;
  timer = setTimeout(() => (lit.value = undefined), LIT_MS);
};
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.epic-arcs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s3);
}
.epic-arc {
  display: flex;
  flex-direction: column;
  padding: var(--s3) var(--s4);
  color: var(--text);
  text-decoration: none;
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
}
.epic-arc .muted {
  font-size: var(--t-xs);
}
.epic-arc:hover {
  background: var(--button-bg-hover);
}
.epic-arc.active {
  background: var(--accent-soft);
  border-color: var(--accent);
}
.epic-courses {
  display: flex;
  flex-direction: column;
  gap: var(--s3);
}
.epic-fold {
  display: inline-flex;
  align-items: center;
  align-self: flex-start;
  gap: var(--s2);
  padding: 0;
  color: var(--text-soft);
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
.epic-head h2,
.epic-head p {
  margin: 0;
}
.epic-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--s4);
}
.epic-part {
  flex: 1 1 300px;
  min-width: 0;
  padding: var(--s4) var(--s5);
  background: var(--panel-inset);
  border: 1px solid var(--line);
  border-radius: var(--radius);
  transition: border-color 0.3s;
}
.epic-part.lit {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft);
}
.epic-part h3 {
  margin: 0 0 var(--s3);
}
.epic-part ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.epic-next {
  display: flex;
  flex-wrap: wrap;
  gap: var(--s2) var(--s3);
  margin: 0;
  padding-top: var(--s3);
  color: var(--text-soft);
  border-top: 1px solid var(--line);
}
.epic-next button {
  padding: 0;
  color: var(--accent);
  font: inherit;
  background: none;
  border: 0;
  cursor: pointer;
}
.epic-next button:hover {
  text-decoration: underline;
}
@media (max-width: 700px) {
  .epic-row {
    flex-direction: column;
    align-items: stretch;
  }
  .epic-part {
    flex: none;
  }
}
</style>
