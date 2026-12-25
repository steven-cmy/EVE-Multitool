import { shallowRef } from 'vue';

/**
 * 玩家写的文字（合同标题、军团和角色简介）里的外部链接。
 * 只放行 http / https；点开前由 App 里的 OutboundDialog 弹窗，写出真实网址。
 */

/** 能打开的外部网址（规范化后的完整写法）；其余协议和写坏的网址返回 undefined */
export function outboundHref(raw: string | undefined): string | undefined {
  if (!raw || !/^https?:\/\//i.test(raw.trim())) return undefined;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** 等待确认的网址；没有时不显示弹窗 */
export const pendingOutbound = shallowRef<string>();

export const askOutbound = (href: string): void => {
  pendingOutbound.value = outboundHref(href);
};

export interface TextPart {
  text: string;
  href?: string;
}

/** 纯文字里的网址：带协议的，以及常见的省略写法 `www.` 和 `discord.gg/` */
const URL_TEXT = /(?<![\p{L}\p{N}@./-])(?:https?:\/\/|www\.|discord\.gg\/)[^\s<>"“”‘’「」『』（），。；！？、]+/giu;
/** 网址后面跟着的标点不算网址的一部分 */
const TRAILING = /[.,;:!?'*\]}]+$/;

/** 句尾标点和多出来的右括号留给正文 */
const trimUrl = (url: string): string => {
  let out = url.replace(TRAILING, '');
  while (out.endsWith(')') && out.split(')').length > out.split('(').length) {
    out = out.slice(0, -1).replace(TRAILING, '');
  }
  return out;
};

/** 把一段纯文字拆成普通文字和网址 */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_TEXT)) {
    const url = trimUrl(match[0]);
    const href = outboundHref(/^https?:/i.test(url) ? url : `https://${url}`);
    if (!href) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: url, href });
    last = match.index + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
