<script setup lang="ts">
/** 技能不够的提示：每个技能一条，影响的任务可以展开看 */
import { useI18n } from 'vue-i18n';
import type { SkillGaps, SkillShort } from '@/modules/industry/domain/plan/skillGaps';
import TypeLabel from '@/shared/type/TypeLabel.vue';

const props = defineProps<{ gaps: SkillGaps; nameOf: (typeID: number) => string }>();
const i18n = useI18n();
const comma = () => i18n.t('plan.process.comma');
const levels = (list: readonly { name: string; level: number }[]) => list.map((entry) => i18n.t('plan.skills.member', { name: entry.name, n: entry.level })).join(comma());
/** 只列前几种，全部的展开看 */
const productsText = (skill: SkillShort) =>
  skill.products.map((entry) => i18n.t('plan.skills.product', { name: props.nameOf(entry.typeID), activity: i18n.t(`plan.activity.${entry.kind}`), n: entry.jobs, level: entry.level }));
</script>

<template>
  <section v-if="gaps.blocked.length || gaps.partial.length || gaps.slower.length" class="plan-skills">
    <template v-for="part in (['blocked', 'partial'] as const)" :key="part">
      <template v-if="gaps[part].length">
        <h3 :class="{ 'bp-warn': part === 'blocked' }">{{ i18n.t(`plan.skills.${part}`, { n: gaps.blockedJobs }) }}</h3>
        <ul>
          <li v-for="skill in gaps[part]" :key="skill.typeID">
            <details>
              <summary>
                <b><TypeLabel :type-id="skill.typeID" :name="nameOf(skill.typeID)" :icon="false" /></b> {{ i18n.t('plan.skills.need', { n: skill.level }) }} · {{ levels(skill.lacking) }} · {{ i18n.t('plan.skills.jobs', { n: skill.jobs, kinds: skill.products.length }) }}
              </summary>
              <p v-if="skill.capable.length" class="bp-note">{{ i18n.t(part === 'blocked' ? 'plan.skills.capableBlocked' : 'plan.skills.capable', { names: skill.capable.join(comma()) }) }}</p>
              <ul class="plan-skills-products">
                <li v-for="text in productsText(skill)" :key="text">{{ text }}</li>
              </ul>
            </details>
          </li>
        </ul>
      </template>
    </template>
    <details v-if="gaps.slower.length">
      <summary>{{ i18n.t('plan.skills.slower', { n: gaps.slower.length }) }}</summary>
      <ul>
        <li v-for="skill in gaps.slower" :key="skill.typeID">
          <b><TypeLabel :type-id="skill.typeID" :name="nameOf(skill.typeID)" :icon="false" /></b> {{ levels(skill.levels) }} · {{ skill.effects.map((effect) => i18n.t(`plan.skills.effect.${effect}`)).join(comma()) }}
        </li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
.plan-skills {
  display: grid;
  gap: var(--s2);
}
.plan-skills h3 {
  margin: 0;
  font-size: var(--t-sm);
}
.plan-skills ul {
  display: grid;
  gap: var(--s1);
  margin: 0;
  padding: 0 0 0 var(--s3);
  list-style: none;
  font-size: var(--t-sm);
}
.plan-skills summary {
  cursor: pointer;
}
.plan-skills p {
  margin: var(--s1) 0;
}
.plan-skills-products {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
  max-height: 260px;
  overflow: auto;
  color: var(--muted);
}
</style>
