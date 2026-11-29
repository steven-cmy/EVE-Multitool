/**
 * 本地化优先级：SDE 官方字段 > 各语言社区俗称 > 自有翻译 > 英文。
 *
 * 社区词表按语言 + key 保存；key 约定为 `type:<typeID>` 或 UI 术语 key。
 * 这里只放少量常用术语作为扩展入口，后续可按语言补充。
 */
const COMMUNITY_TERMS: Record<string, Record<string, string>> = {
  en: {
    'term:hac': 'Heavy Assault Cruiser',
    'term:logi': 'Logistics',
    'term:dictor': 'Interdictor',
  },
  zh: {
    'term:hac': '重型突击巡洋舰',
    'term:logi': '后勤舰',
    'term:dictor': '拦截舰',
  },
};

export interface LocalizedInput {
  official?: string;
  /** 社区俗称 key，例如 type:587 */
  communityKey?: string;
  /** 自己维护的翻译 */
  own?: string;
  language: string;
  fallback?: string;
}

export function resolveLocalized(input: LocalizedInput): string {
  const official = input.official?.trim();
  if (official) {
    return official;
  }
  const key = input.communityKey;
  const community = key ? COMMUNITY_TERMS[input.language]?.[key] : undefined;
  if (community) {
    return community;
  }
  const own = input.own?.trim();
  if (own) {
    return own;
  }
  const fallback = input.fallback?.trim();
  if (fallback) {
    return fallback;
  }
  return key ? (COMMUNITY_TERMS.en?.[key] ?? '') : '';
}

/** 仅用于测试/调试的社区词表快照。 */
export const communityTerms = COMMUNITY_TERMS;
