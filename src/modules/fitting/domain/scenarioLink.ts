import type { Fit } from '@eveshipfit/dogma-engine';
import { decodeEft, encodeEft } from '@/shared/fit/fit';
import { parseScenario, type Boost, type Scenario } from './scenario';

/**
 * 附加条件的分享参数（`&scenario=`）：紧凑 JSON 的 base64url。
 * 提供加成的装配用 esf 链接表示，和主装配的 `?fit=` 是同一种格式。
 */

export const SCENARIO_PARAM = 'scenario';

/** 参数最长多少字符；再长多半不是本站生成的 */
const MAX_LENGTH = 60_000;

type PackedBoost =
  | [kind: 'l', link: string, strength: number, mindlink: 0 | 1, off: 0 | 1]
  | [kind: 'f', name: string, esf: string, skills: 'all5' | 'current', off: 0 | 1];

interface Packed {
  b?: PackedBoost[];
  /** 环境效果的 typeID */
  e?: number[];
}

/** 没有附加条件时返回 undefined，链接和以前一样 */
export async function encodeScenario(
  scenario: Scenario,
  exportLink: (fit: Fit) => Promise<string>,
): Promise<string | undefined> {
  const packed: Packed = {};
  if (scenario.boosts?.length) {
    packed.b = await Promise.all(
      scenario.boosts.map(
        async (boost): Promise<PackedBoost> =>
          boost.kind === 'links'
            ? ['l', boost.link, boost.strength, boost.mindlink ? 1 : 0, boost.off ? 1 : 0]
            : ['f', boost.name, await exportLink(boost.fit), boost.skills, boost.off ? 1 : 0],
      ),
    );
  }
  if (scenario.environment?.length) {
    packed.e = scenario.environment;
  }
  return Object.keys(packed).length > 0 ? encodeEft(JSON.stringify(packed)) : undefined;
}

/** 认不出的部分跳过；整段坏掉时当作没有附加条件 */
export async function decodeScenario(
  text: string,
  importLink: (esf: string) => Promise<Fit>,
): Promise<Scenario> {
  if (text.length > MAX_LENGTH) {
    return {};
  }
  let packed: Packed;
  try {
    packed = JSON.parse(decodeEft(text)) as Packed;
  } catch {
    return {};
  }
  if (typeof packed !== 'object' || packed === null) {
    return {};
  }
  const boosts: (Boost | undefined)[] = await Promise.all(
    (Array.isArray(packed.b) ? packed.b.slice(0, 20) : []).map(async (entry) => {
      if (!Array.isArray(entry)) {
        return undefined;
      }
      const off = entry[4] ? { off: true } : {};
      if (entry[0] === 'l') {
        return {
          kind: 'links' as const,
          link: entry[1],
          strength: entry[2],
          mindlink: entry[3] === 1,
          ...off,
        };
      }
      try {
        const fit = await importLink(String(entry[2]).replace(/^esf1:/i, ''));
        return { kind: 'fit' as const, name: entry[1], fit, skills: entry[3], ...off };
      } catch {
        return undefined;
      }
    }),
  );
  return parseScenario({ boosts, environment: packed.e });
}

/** 从粘贴的分享链接里取出附加条件参数 */
export const extractScenario = (text: string): string | undefined =>
  new RegExp(`[?&]${SCENARIO_PARAM}=([A-Za-z0-9_-]+)`).exec(text)?.[1];
