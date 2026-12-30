import type { Fit, FitItem } from '@eveshipfit/dogma-engine';
import { FITTING_LIMITS, type NewEsiFitting } from '@/core/esi/fittings';
import { markupLength } from '@/shared/eve-text/format';
import { NO_EXPORT_DETAILS, type ExportDetails } from './exportDetails';

type EsiFlag = NewEsiFitting['items'][number]['flag'];

const RACK_FLAG: Partial<Record<FitItem['slot']['type'], string>> = {
  high: 'HiSlot',
  medium: 'MedSlot',
  low: 'LoSlot',
  rig: 'RigSlot',
  subsystem: 'SubSystemSlot',
  service: 'ServiceSlot',
};

const flagOf = (item: FitItem): EsiFlag => {
  const rack = RACK_FLAG[item.slot.type];
  if (rack && 'index' in item.slot) {
    return `${rack}${item.slot.index}` as EsiFlag;
  }
  if (item.slot.type === 'drone_bay') return 'DroneBay';
  if (item.slot.type === 'fighter_bay' || item.slot.type === 'fighter_tube') return 'FighterBay';
  return 'Cargo';
};

/**
 * 装配 → ESI 新建装配的请求体。写法和 XML 导出一致：每个槽位只有一件装备，装填的弹药、
 * 激活的脑插和增效剂合并进货柜。同一位置的同类物品合并成一项。
 */
export function buildEsiFitting(
  fit: Fit,
  name: string,
  description = '',
  details: ExportDetails = NO_EXPORT_DETAILS,
): NewEsiFitting {
  const items = new Map<string, NewEsiFitting['items'][number]>();
  const add = (flag: EsiFlag, type_id: number, quantity: number) => {
    const key = `${flag}:${type_id}`;
    const existing = items.get(key);
    if (existing) existing.quantity += quantity;
    else items.set(key, { flag, type_id, quantity });
  };
  for (const item of fit.items) {
    add(flagOf(item), item.type_id, item.quantity ?? 1);
    if (item.charge) {
      add('Cargo', item.charge.type_id, details.chargesLoaded(item));
    }
  }
  return {
    name: name.trim(),
    description,
    ship_type_id: fit.ship.type_id,
    items: [...items.values()],
  };
}

/**
 * 装配里会存进游戏的内容（舰船、名称、每个位置的物品和装填的弹药），用来判断有没有改动。
 * 装备的开关状态和突变数值存不进游戏，不算改动。
 */
export function fitSignature(fit: Fit, name: string): string {
  const counts = new Map<string, number>();
  for (const item of fit.items) {
    const key = [flagOf(item), item.type_id, item.charge?.type_id ?? ''].join(':');
    counts.set(key, (counts.get(key) ?? 0) + (item.quantity ?? 1));
  }
  const items = [...counts].map(([key, count]) => `${key}=${count}`).sort();
  return [fit.ship.type_id, name.trim(), ...items].join('|');
}

export type EsiFittingProblem = 'empty' | 'tooMany' | 'name' | 'description';

/** 按 ESI 规范的限制检查，发请求前就能发现的问题。描述超长时不截断：会把标签从中间切开 */
export function esiFittingProblem(fitting: NewEsiFitting): EsiFittingProblem | undefined {
  const length = [...fitting.name].length;
  if (length < 1 || length > FITTING_LIMITS.name) return 'name';
  if (markupLength(fitting.description) > FITTING_LIMITS.description) return 'description';
  if (fitting.items.length < 1) return 'empty';
  return fitting.items.length > FITTING_LIMITS.items ? 'tooMany' : undefined;
}

/** 突变装备和无人机的件数：ESI 只记类型，突变数值保存不了 */
export const mutatedCount = (fit: Fit): number =>
  fit.items.reduce((sum, item) => sum + (item.mutation ? (item.quantity ?? 1) : 0), 0);
