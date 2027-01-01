import { unwrapPython } from '@/shared/eve-html/python';
import { DEFAULT_FONT, parseEveText, serializeEveText, type EveText } from './format';

/**
 * 文字用在游戏的哪个地方：上限、预览的底色和宽度。测出新数字改这张表就行。
 * 底色和宽度取自游戏截图；`linear` 是把前景和底色在线性空间混合，`plain` 是普通混合，
 * 只影响半透明的字。
 */
export interface UseSpec {
  /** 原文最多多少个字符 */
  limit: number;
  /** 上限有多可靠：`exact` 查实，`about` 抽查推断，`unknown` 没查到、按常见的提示 */
  limitKind: 'exact' | 'about' | 'unknown';
  blend: 'linear' | 'plain';
  background: string;
  /** 默认宽度（像素），游戏窗口能拉宽，所以这里也能调 */
  width: number;
  /** 全文没有格式时游戏显示成系统消息的粉色；有一处格式，其余就变成白色 */
  motd?: boolean;
  /** 上限在提交时按原文检查，可以用嵌套的标签省字数；实测过的才写 */
  nested?: boolean;
  /** 查看页把 showinfo 链接画成正文的颜色 */
  viewPage?: boolean;
}

const BIO = { blend: 'linear', background: '#060808', width: 820 } as const;
const MOTD = { blend: 'plain', background: '#0b0b0b', width: 330, motd: true } as const;

export const USES = {
  bio: { ...BIO, limit: 2500, limitKind: 'exact', viewPage: true },
  corporation: { ...BIO, limit: 4000, limitKind: 'about' },
  bulletin: { ...BIO, limit: 4000, limitKind: 'exact' },
  channelMotd: { ...MOTD, nested: true, limit: 4000, limitKind: 'about' },
  fleetMotd: { ...MOTD, limit: 4000, limitKind: 'unknown' },
  mail: { ...BIO, limit: 10000, limitKind: 'exact' },
  fitting: { ...BIO, limit: 500, limitKind: 'exact', background: '#040505', width: 376 },
  structure: { ...BIO, limit: 1000, limitKind: 'exact' },
  notepad: { ...BIO, limit: 3900, limitKind: 'about' },
  calendar: { ...BIO, limit: 4000, limitKind: 'unknown' },
  recruitment: { ...BIO, limit: 4000, limitKind: 'unknown' },
} satisfies Record<string, UseSpec>;

export type UseId = keyof typeof USES;
export const useIds = Object.keys(USES) as UseId[];
export const useSpec = (id: UseId): UseSpec => USES[id];
export const isUseId = (value: unknown): value is UseId =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(USES, value);

export const MOTD_PINK = '#ffa94a4a';
/** 频道 MOTD 里没有指定颜色的字：默认白，或系统消息的粉色 */
export type MotdDefault = 'white' | 'pink';

/** 没有指定颜色的字写成什么颜色 */
export const defaultColorFor = (use: UseId, motdDefault: MotdDefault): string =>
  useSpec(use).motd && motdDefault === 'pink' ? MOTD_PINK : DEFAULT_FONT.color;

/** 复制进游戏的原文；字数也按它算 */
export const markupFor = (text: EveText, use: UseId, motdDefault: MotdDefault = 'white'): string =>
  serializeEveText(text, {
    plainWhenUnformatted: useSpec(use).motd,
    defaultColor: defaultColorFor(use, motdDefault),
  });

/** 改过的文字写回去：内容和读来时一样就原样返回，不改写原文 */
export function markupUnlessSame(original: string, text: EveText, use: UseId): string {
  const next = markupFor(text, use);
  return next === markupFor(parseEveText(unwrapPython(original)).text, use) ? original : next;
}
