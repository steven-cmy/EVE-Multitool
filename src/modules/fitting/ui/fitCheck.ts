import type { Fit as EsfFit } from '@eveshipfit/dogma-engine';
import { getType, loadFittingIndexRows } from '@/core/sde';
import type { Localized } from '@/core/sde/types';
import { useSkillStore } from '@/modules/character';
import { type DamageShares, SINGLE_DAMAGE } from '@/modules/fitting/domain/damageProfiles';
import { getEngineClient } from '@/modules/fitting/domain/engine/client';
import type { FitStats } from '@/modules/fitting/domain/engine/esf';
import type { Neut, Threatened } from '@/modules/fitting/domain/engine/threat';
import { ABYSSAL_META_GROUP } from '@/modules/fitting/domain/model';
import { isStructureCategory } from '@/modules/fitting/domain/shipFilter';
import { useFittingStore } from '@/modules/fitting/store/FittingStore';
import { calcRequest, TURRET_FITTED, typesWithEffects } from '@/modules/fitting/ui/calcRequest';
import { type FitReading, readFitText } from '@/modules/fitting/ui/readFit';
import { applySiteProfile, useConditions } from '@/modules/fitting/ui/useConditions';

export { applySiteProfile };

/** 装在发射器硬点上（launcherFitted） */
const LAUNCHER_FITTED = 40;
/** 微型跃迁推进器（moduleBonusMicrowarpdrive） */
const MICROWARPDRIVE = 6730;

/** 要检查的装配：已保存的有编号，粘贴的没有 */
export interface CheckedFit {
  savedID?: string;
  name: string;
  fit: EsfFit;
}
export interface FitCheckResult {
  stats: FitStats;
  threat: Threatened;
}
/** 一套准备好的装配，换伤害、换毁电反复算 */
export interface FitCheck {
  ship: { typeID: number; name?: Localized };
  turrets: boolean;
  launchers: boolean;
  microwarp: boolean;
  run: (damage: DamageShares, neuts: readonly Neut[]) => Promise<FitCheckResult>;
}

/** 选装配、读装配文字、准备计算；口径和装配窗口一样，不含放出的无人机 */
export async function openFitCheck(t: FitReading['t']) {
  const skillStore = useSkillStore();
  const library = useFittingStore();
  const engine = getEngineClient();
  const [rows] = await Promise.all([
    loadFittingIndexRows(),
    engine.init(),
    // “全 5”要先知道有哪些技能，没读到时会按没有技能算
    skillStore.ensureSkillIDs(),
  ]);
  const categories = new Map(rows.map((row) => [row[0], row[1]]));
  const isStructureType = (typeID: number) => isStructureCategory(categories.get(typeID));
  const abyssalTypes = new Set(
    rows.filter((row) => row[3] === ABYSSAL_META_GROUP).map((row) => row[0]),
  );
  const usable = ({ fit }: CheckedFit) => !isStructureType(fit.ship.type_id);

  /** 已保存的舰船装配，新的在前 */
  const saved = (): CheckedFit[] =>
    library.sorted.map(({ id, name, fit }) => ({ savedID: id, name, fit })).filter(usable);

  /** 认不出或者是建筑时抛出写给用户看的原因 */
  const read = async (text: string): Promise<CheckedFit & { skipped: string[] }> => {
    const found = await readFitText(text, { skills: skillStore.skills, isStructureType, t });
    if (!usable({ name: '', fit: found.fit })) throw new Error(t('fitting.errors.structureFit'));
    return { name: found.name ?? '', fit: found.fit, skipped: found.skipped ?? [] };
  };

  const prepare = async ({ fit }: CheckedFit): Promise<FitCheck> => {
    const conditions = useConditions();
    const [ship, high, medium] = await Promise.all([
      getType(fit.ship.type_id),
      typesWithEffects(fit, 'high'),
      typesWithEffects(fit, 'medium'),
    ]);
    const sideEffects = (typeID: number) =>
      conditions.boosterSideEffectIDs.value[typeID] ??
      fit.items.find(({ slot, type_id }) => slot.type === 'booster' && type_id === typeID)
        ?.booster_side_effects ??
      [];
    const run: FitCheck['run'] = async (damage, neuts) => {
      const request = await calcRequest(fit, {
        skillStore,
        skills: skillStore.skills,
        conditions,
        damage: Object.fromEntries(SINGLE_DAMAGE.map((key, i) => [key, damage[i]!])),
        abyssalTypes,
        isStructureType,
        boosterSideEffects: sideEffects,
      });
      const { stats, threat } = await engine.calculate({
        ...request,
        validate: false,
        threat: { neuts: neuts.map((neut) => ({ ...neut })) },
      });
      return { stats, threat: threat! };
    };
    return {
      ship: { typeID: fit.ship.type_id, name: ship?.name },
      turrets: high(TURRET_FITTED).length > 0,
      launchers: high(LAUNCHER_FITTED).length > 0,
      microwarp: medium(MICROWARPDRIVE).length > 0,
      run,
    };
  };

  return {
    saved,
    read,
    prepare,
    /** 按哪套技能算，和装配窗口当前选的一样 */
    skills: () => t(`fitting.skills.${skillStore.preset}`),
  };
}
export type FitCheckTool = Awaited<ReturnType<typeof openFitCheck>>;
