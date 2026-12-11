import type { HitQuality, LogLang } from './types';

/**
 * 日志词表。只记录“真样本里见过”的写法，新语言/新写法由样本驱动补充；
 * 没有收录的行不会被猜测，而是进入“未识别”统计。
 *
 * 命中等级的中文对照取自本机真实中文日志的出现频次，
 * 其中「致命一击」对应 Wrecks 是按强度排序与出现位置推断的（待有双语对照样本确认）。
 */

export const HEADER_LABELS: Record<LogLang, { title: string[]; listener: string[]; session: string[] }> = {
  en: { title: ['Gamelog'], listener: ['Listener'], session: ['Session Started'] },
  zh: { title: ['游戏记录'], listener: ['收听者'], session: ['进程开始'] },
};

export const QUALITY_WORDS: Record<string, HitQuality> = {
  Wrecks: 'wrecks',
  Smashes: 'smashes',
  Penetrates: 'penetrates',
  Hits: 'hits',
  'Glances Off': 'glances',
  Grazes: 'grazes',
  致命一击: 'wrecks',
  强力一击: 'smashes',
  穿透: 'penetrates',
  命中: 'hits',
  擦过: 'glances',
  轻轻擦过: 'grazes',
};

export const DIRECTION_WORDS: Record<string, 'out' | 'in'> = {
  to: 'out',
  from: 'in',
  对: 'out',
  来自: 'in',
};

/** 色码（combat 行第一个 color 标记）。 */
export const COLOR = {
  neutOut: 'ff7fffff',
  neutIn: 'ffe57f7f',
} as const;
