import { shallowRef } from 'vue';
import { iconServiceBase, iconServiceFallbackBase, statusUrl } from '@/core/runtimeConfig';
import { isTrustedHost } from './trustedHosts';

/**
 * 外部链接。全站的外链（自己写的和玩家写的）打开前都由 App 里的 OutboundDialog 弹窗，写出真实网址；
 * 用户信任的域名（`trustedHosts.ts`）直接打开。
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

/** 本站自己的地址：当前域名，以及部署时配置的状态页和图标服务 */
const isOwn = (url: URL): boolean =>
  url.origin === window.location.origin ||
  [statusUrl(), iconServiceBase(), iconServiceFallbackBase()].some(
    (base) => base && outboundHref(base) && new URL(base).origin === url.origin,
  );

/** 打开前要确认的网址；站内地址、已信任的域名和非 http 链接返回 undefined */
export function needsConfirm(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw, document.baseURI);
  } catch {
    return undefined;
  }
  if (!outboundHref(url.href) || isOwn(url) || isTrustedHost(url.host)) return undefined;
  return url.href;
}

/** 脚本里打开外部网址用它，不要直接 `window.open` */
export function openOutbound(href: string): void {
  if (needsConfirm(href)) askOutbound(href);
  else window.open(href, '_blank', 'noopener,noreferrer');
}

/**
 * 拦截全站的外链点击：普通点击、Ctrl/Shift+点击、回车和中键。
 * 在捕获阶段处理，页面里的 `@click.stop` 不影响；只取消默认的打开动作，不阻断事件。
 * 右键菜单里的“在新标签页打开”由浏览器执行，网页拦不到。
 */
export function guardOutbound(isConfirmed: (link: Element) => boolean): () => void {
  const onClick = (event: MouseEvent) => {
    if (event.button > 1) return;
    const link = event.target instanceof Element ? event.target.closest('a') : null;
    const raw = link?.getAttribute('href') ?? link?.getAttribute('xlink:href');
    if (!link || !raw || isConfirmed(link)) return;
    const href = needsConfirm(raw);
    if (!href) return;
    event.preventDefault();
    askOutbound(href);
  };
  window.addEventListener('click', onClick, true);
  window.addEventListener('auxclick', onClick, true);
  return () => {
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('auxclick', onClick, true);
  };
}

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
