import type { Fit } from '@eveshipfit/dogma-engine';
import { isLinkKey } from './boosts';
import { settleEnvironments } from './environments';
import { parseGraph, type GraphSettings } from './graphSettings';

/**
 * 装配以外的条件：谁给指挥加成、在什么环境里等。
 *
 * 直接挂在装配对象上（引擎不认识这个字段，会忽略），这样标签页、保存、撤销都自动带上它。
 * 分享链接里单独用一个参数，`?fit=` 本身保持和 eveship.fit 兼容。
 */

/** 标准指挥加成 */
export interface LinkBoost {
  kind: 'links';
  link: string;
  strength: number;
  mindlink: boolean;
  off?: boolean;
}

/** 由另一套装配提供的指挥加成；存的是当时的副本，删改原装配不影响这里 */
export interface FitBoost {
  kind: 'fit';
  name: string;
  fit: Fit;
  /** 提供者的技能：满级，或者和当前装配用同一套 */
  skills: 'all5' | 'current';
  /** 来自哪个已保存的装配（用来提示原装配改过了） */
  savedId?: string;
  off?: boolean;
}

export type Boost = LinkBoost | FitBoost;

export interface Scenario {
  boosts?: Boost[];
  /** 天象等环境效果的 typeID，见 environments.ts */
  environment?: number[];
  /** DPS 模拟的目标和设置；不影响面板数值 */
  graph?: GraphSettings;
}

export type ScenarioFit = Fit & { scenario?: Scenario };

export const scenarioOf = (fit: Fit): Scenario => (fit as ScenarioFit).scenario ?? {};

/** 去掉装配上的附加条件（作为加成来源、导出时用） */
export function withoutScenario(fit: Fit): Fit {
  const rest: ScenarioFit = { ...fit };
  delete rest.scenario;
  return rest;
}

/** 空的条件不留字段，这样没用过这些功能的装配和以前一模一样 */
export function withScenario(fit: Fit, scenario: Scenario): Fit {
  const entries = Object.entries(scenario).filter(
    ([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0),
  );
  const rest = withoutScenario(fit);
  return entries.length > 0
    ? ({ ...rest, scenario: Object.fromEntries(entries) } as ScenarioFit)
    : rest;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseBoost(raw: unknown): Boost[] {
  if (!isRecord(raw)) {
    return [];
  }
  const off = raw.off === true ? { off: true } : {};
  if (raw.kind === 'links' && isLinkKey(raw.link)) {
    const strength = Math.round(Number(raw.strength));
    return [
      {
        kind: 'links',
        link: raw.link,
        strength: strength >= 0 && strength <= 5 ? strength : 0,
        mindlink: raw.mindlink === true,
        ...off,
      },
    ];
  }
  if (raw.kind === 'fit' && isRecord(raw.fit)) {
    const { ship, items } = raw.fit;
    if (!isRecord(ship) || typeof ship.type_id !== 'number' || !Array.isArray(items)) {
      return [];
    }
    return [
      {
        kind: 'fit',
        name: typeof raw.name === 'string' ? raw.name.slice(0, 100) : '',
        fit: withoutScenario(raw.fit as unknown as Fit),
        skills: raw.skills === 'current' ? 'current' : 'all5',
        ...(typeof raw.savedId === 'string' ? { savedId: raw.savedId } : {}),
        ...off,
      },
    ];
  }
  return [];
}

/** 外部来的条件（分享链接、旧的本地存储）只留认得的部分 */
export function parseScenario(raw: unknown): Scenario {
  if (!isRecord(raw)) {
    return {};
  }
  const boosts = Array.isArray(raw.boosts) ? raw.boosts.slice(0, 20).flatMap(parseBoost) : [];
  const environment = Array.isArray(raw.environment)
    ? settleEnvironments((raw.environment as number[]).slice(0, 50))
    : [];
  const graph = parseGraph(raw.graph);
  return {
    ...(boosts.length > 0 ? { boosts } : {}),
    ...(environment.length > 0 ? { environment } : {}),
    ...(graph ? { graph } : {}),
  };
}
