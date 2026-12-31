/**
 * 导入文本自动识别（EFT / DNA / ESI JSON / esf/1 分享链接）。
 *
 * eveship.fit 的分享链接形如 `?fit=esf1:Ctg...`；`esf1:` 后面是 base64url 的二进制装配。
 * 引擎的 `load_esf_link` 接受带或不带 `esf1:` 的形式，这里统一剥掉前缀再交给引擎。
 */

import { FITTING_LINK } from './dna';

export type ImportFormat = 'eft' | 'dna' | 'esi' | 'esf';

/** 从文本或完整 URL 里取出 esf 链接（去掉 esf1: 前缀） */
export function extractEsfLink(input: string): string | undefined {
  const text = input.trim();
  if (!text) {
    return undefined;
  }

  const fromUrl = /[?&]fit=([^&\s]+)/i.exec(text);
  const raw = fromUrl?.[1] ? decodeURIComponent(fromUrl[1]) : text;

  const match = /^esf1[:\-](.+)$/i.exec(raw.trim());
  if (match?.[1]) {
    return match[1];
  }
  // 裸 base64url（无 esf1: 前缀）只有在本行没有空格、看起来像 base64 时才认
  if (/^[A-Za-z0-9_-]{40,}$/.test(raw.trim())) {
    return raw.trim();
  }
  return undefined;
}

/** 引擎只认小写的 `/offline`；游戏、pyfa 和本站导出写的是 `/OFFLINE` */
export const normalizeEft = (text: string): string =>
  dropTranslatedMarks(text.trimStart().replace(LOCALIZED_TAG, '$1'))
    .replace(/[ \t]*\/offline[ \t]*$/gim, ' /offline')
    .replace(EMPTY_SLOT_ALIAS, (_, rack: string) =>
      /^h/i.test(rack) ? '[Empty High slot]' : '[Empty Med slot]',
    )
    .replace(DRONE_MUTATION, '$1');

/** 空槽位的其它写法；引擎只认 High / Med，遇到这些会整份报错 */
const EMPTY_SLOT_ALIAS = /^[ \t]*\[empty (hi|mid|medium) slot\][ \t]*$/gim;

/** 客户端的本地化标签，hint 里是英文名 */
const LOCALIZED_TAG = /<localized hint="([^"]+)">.*?<\/localized>/gi;

/** 客户端给翻译过的名字加的 `*`（在船名、物品名或弹药名末尾；装配名里的星号不动） */
const dropTranslatedMarks = (text: string): string =>
  text
    .split('\n')
    .map((line, index) =>
      index === 0
        ? line.replace(/^(\[[^,\]]+?)\*(?=,)/, '$1')
        : line.replace(/\*(?=[ \t]*(?:,|\/offline|x\d+\s*$|\[\d+\]|\r?$))/gi, ''),
    )
    .join('\n');

/**
 * 无人机行上的突变编号（PyFa 写成 `Hammerhead II x5 [1]`）。引擎的 EFT 解析不认，
 * 先按原版读入，再由 attachEftMutations 补上突变。
 */
const DRONE_MUTATION = /^([^\r\n[\]]+ x\d+)[ \t]+\[\d+\][ \t]*$/gm;

export function detectImportFormat(input: string): ImportFormat {
  const text = input
    .trim()
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');
  if (!text) {
    return 'eft';
  }
  if (extractEsfLink(text)) {
    return 'esf';
  }
  if (/[?&]fit=/i.test(text)) {
    return 'esf';
  }
  if (/^\s*[{[]/.test(text) && /"(ship_type_id|items)"\s*:/.test(text)) {
    return 'esi';
  }
  if (FITTING_LINK.test(text) || /^fitting:/i.test(text) || /^\d+:\d+(?:[;:]|$)/.test(text)) {
    return 'dna';
  }
  return 'eft';
}
