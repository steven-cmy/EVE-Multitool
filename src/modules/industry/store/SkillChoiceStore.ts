import { watch } from 'vue';
import { defineStore } from 'pinia';
import { MANUAL_SOURCE_ID } from '@/shared/skillLevels';
import { blueprintSetup } from '@/modules/industry/domain/blueprints/setup';
import { reactionSetup } from '@/modules/industry/domain/jobs/reaction/setup';
import { industrySetup } from '@/modules/industry/domain/setup';
import { usePlanStore } from '@/modules/industry/store/PlanStore';

export const DEFAULT_CHARACTER_ID = 'default-character';

interface Choice {
  profileId: string;
  profileChosen: boolean;
  manualLevels: Record<number, number>;
}

/**
 * 技能来源（选哪个角色、手填的等级）：工业页各活动和生产计划共用一份。
 * 各活动仍然只读自己的设置，这里负责在任何一处改动后写到其余几处；计划里对应“手动输入”的是默认角色档案。
 */
export const useSkillChoiceStore = defineStore('IndustrySkillChoice', () => {
  const plan = usePlanStore();
  const industry = industrySetup();
  const setups: Choice[] = [industry, blueprintSetup(), reactionSetup()];
  const alphas = [industry, blueprintSetup()];
  const pick = ({ profileId, profileChosen, manualLevels }: Choice): Choice => ({
    profileId,
    profileChosen,
    manualLevels: { ...manualLevels },
  });

  const share = (choice: Choice) => {
    const next = pick(choice);
    const text = JSON.stringify(next);
    for (const setup of setups) if (JSON.stringify(pick(setup)) !== text) Object.assign(setup, pick(next));
  };
  /** 工业页选的 → 计划 */
  const toPlan = () => {
    if (!plan.ready || !industry.profileChosen) return;
    const id = industry.profileId === MANUAL_SOURCE_ID ? DEFAULT_CHARACTER_ID : industry.profileId;
    if (plan.state.characterId !== id || !plan.state.characterChosen) plan.chooseCharacter(id);
  };

  // 以前各存各的：选过角色的那份优先；手填的等级合在一起，同一技能以制造的为准
  const first = setups.find((setup) => setup.profileChosen) ?? industry;
  share({
    profileId: first.profileId,
    profileChosen: first.profileChosen,
    manualLevels: Object.assign({}, ...[...setups].reverse().map((setup) => setup.manualLevels)),
  });
  for (const setup of setups) {
    watch(
      () => JSON.stringify(pick(setup)),
      () => {
        share(setup);
        toPlan();
      },
    );
  }
  for (const setup of alphas) {
    watch(
      () => setup.alpha,
      (alpha) => alphas.forEach((other) => (other.alpha = alpha)),
    );
  }

  watch(
    () => [plan.ready, plan.state.characterId, plan.state.characterChosen] as const,
    ([ready, id, chosen], old) => {
      if (!ready) return;
      // 计划刚读出来时，工业页选过的优先
      if (!old?.[0] && industry.profileChosen) return toPlan();
      if (!chosen || (id === DEFAULT_CHARACTER_ID && industry.profileId === MANUAL_SOURCE_ID)) return;
      if (industry.profileId !== id || !industry.profileChosen) share({ ...pick(industry), profileId: id, profileChosen: true });
    },
    { immediate: true },
  );

  return { industry };
});
