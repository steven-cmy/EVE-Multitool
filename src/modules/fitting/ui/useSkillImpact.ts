import { computed, ref, shallowRef, watch } from 'vue';
import { itemAt, type RackKind } from '@/modules/fitting/domain/model';
import type { AffectingSkill } from '@/modules/fitting/domain/engine/skillImpact';
import type { useFitBase } from '@/modules/fitting/ui/useFitBase';
import type { useFitEngine } from '@/modules/fitting/ui/useFitEngine';
import { keepOnBack } from '@/shared/back/pageMemory';

export type SkillImpactDeps = Pick<
  ReturnType<typeof useFitBase>,
  'fit' | 'stats' | 'skillStore' | 'activeTabId'
> &
  Pick<ReturnType<typeof useFitEngine>, 'calculateFit'>;

/** “影响技能”窗口：打开时才算，装配或技能每次重算后跟着更新 */
export function useSkillImpact(deps: SkillImpactDeps) {
  const { fit, stats, skillStore, activeTabId, calculateFit } = deps;

  const showSkills = ref(false);
  /** 看哪件装备；没有时只列出临时改过的技能 */
  const skillSlot = ref<{ kind: RackKind; index: number }>();
  keepOnBack('fit.skills', showSkills);
  keepOnBack('fit.skillSlot', skillSlot);
  const affecting = shallowRef<AffectingSkill[]>();
  const skillsError = ref<string>();

  const skillItem = computed(
    () => skillSlot.value && itemAt(fit.value, skillSlot.value.kind, skillSlot.value.index),
  );

  const openSkills = (slot?: { kind: RackKind; index: number }) => {
    affecting.value = undefined;
    skillSlot.value = slot;
    showSkills.value = true;
  };

  let token = 0;
  watch([showSkills, skillSlot, stats], async () => {
    const current = ++token;
    const slot = skillSlot.value;
    if (!showSkills.value || !slot || !skillItem.value) {
      return;
    }
    try {
      await skillStore.ensureSkillIDs();
      const { skills } = await calculateFit(fit.value, {
        impact: { slot: { ...slot }, skillIDs: [...skillStore.skillIDs] },
      });
      if (current === token) {
        affecting.value = skills ?? [];
        skillsError.value = undefined;
      }
    } catch (error) {
      if (current === token) {
        skillsError.value = error instanceof Error ? error.message : String(error);
      }
    }
  });
  watch(activeTabId, (_id, before) => {
    // 打开页面时载入上次的标签页，不算切换
    if (before !== undefined) showSkills.value = false;
  });

  return { showSkills, skillItem, affecting, skillsError, openSkills };
}
