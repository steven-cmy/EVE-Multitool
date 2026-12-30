/**
 * 按 MediaWiki 的规矩读 EVE University Wiki：只走 api.php，一次一个请求，间隔至少 2 秒，带 maxlag。
 * 网站不让读（robots.txt、401、403、要求验证的页面）就抛 Refused，调用方停下来报告，不换别的办法。
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const WIKI = 'https://wiki.eveuniversity.org/';
/** 两个请求之间至少隔这么久（毫秒） */
export const GAP = 2000;
/** 匿名用户一次最多查这么多页 */
export const BATCH = 50;
const TRIES = 6;
/** 服务器要求等得比这还久时停下来，改天再跑 */
const LONGEST_WAIT = 15 * 60 * 1000;

/** 网站不让读 */
export class Refused extends Error {}

/** robots.txt 允不允许读这个路径：先找写着我们名字的那组，没有就用 *；最长的规则为准，一样长时允许 */
export function robotsAllow(text, agent, target) {
  const groups = [];
  let open = false;
  for (const line of text.split(/\r?\n/)) {
    const [, key, value] = /^\s*([\w-]+)\s*:\s*(.*?)\s*(?:#.*)?$/.exec(line) ?? [];
    if (!key) continue;
    if (key.toLowerCase() === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1).agents.push(value.toLowerCase());
      open = true;
    } else {
      open = false;
      if (/^(dis)?allow$/i.test(key) && value) {
        groups.at(-1)?.rules.push({ allow: /^allow$/i.test(key), value });
      }
    }
  }
  const name = agent.toLowerCase();
  const own = groups.filter(({ agents }) => agents.some((a) => a !== '*' && name.includes(a)));
  const used = own.length ? own : groups.filter(({ agents }) => agents.includes('*'));
  const matches = (value) =>
    new RegExp(
      `^${value
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replaceAll('*', '.*')
        .replace(/\\\$$/, '$')}`,
    ).test(target);
  const [best] = used
    .flatMap(({ rules }) => rules)
    .filter(({ value }) => matches(value))
    .sort((a, b) => b.value.length - a.value.length || Number(b.allow) - Number(a.allow));
  return best?.allow ?? true;
}

/** 首页写明了 api.php 在哪里；必须在同一个网站上 */
export function apiFrom(html, base = WIKI) {
  const tag = /<link\b[^>]*\brel="EditURI"[^>]*>/i.exec(html)?.[0];
  const href = /\bhref="([^"]+)"/i.exec(tag ?? '')?.[1]?.replaceAll('&amp;', '&');
  if (!href) throw new Error('the main page does not say where api.php is');
  const url = new URL(href, base);
  if (url.host !== new URL(base).host) throw new Error(`api.php is on another site: ${url.host}`);
  return `${url.origin}${url.pathname}`;
}

/**
 * 每个响应按地址存一份，中断后重跑只补没有取到的。
 *
 * @param cacheDir 存响应的文件夹；删掉它就是全部重新取
 */
export function createClient({
  cacheDir,
  agent,
  base = WIKI,
  gap = GAP,
  fetchImpl = fetch,
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = console.log,
}) {
  fs.mkdirSync(cacheDir, { recursive: true });
  let last = 0;
  let api;
  const counts = { sent: 0, cached: 0 };

  /** 一个请求；`check` 看内容能不能用，返回要再等多少毫秒（能用时不返回） */
  async function get(url, check = () => undefined) {
    const file = path.join(cacheDir, `${createHash('sha1').update(url).digest('hex')}.txt`);
    if (fs.existsSync(file)) {
      counts.cached++;
      return fs.readFileSync(file, 'utf8');
    }
    for (let attempt = 1; ; attempt++) {
      const rest = last + gap - Date.now();
      if (rest > 0) await wait(rest);
      counts.sent++;
      let again;
      let why;
      try {
        const response = await fetchImpl(url, {
          headers: { 'User-Agent': agent, 'Accept-Encoding': 'gzip' },
          signal: AbortSignal.timeout(60_000),
        });
        const text = await response.text();
        const asked = Number(response.headers.get('retry-after')) * 1000 || 0;
        if (
          [401, 403, 451].includes(response.status) ||
          response.headers.get('cf-mitigated') ||
          (response.status === 503 && !asked && /<html/i.test(text))
        ) {
          throw new Refused(`HTTP ${response.status} for ${url}`);
        }
        if (response.status === 429 || response.status >= 500) {
          again = asked || 10_000 * attempt;
          why = `HTTP ${response.status}`;
        } else if (response.status === 404 && url.endsWith('/robots.txt')) {
          fs.writeFileSync(file, '');
          return '';
        } else if (!response.ok) {
          throw new Error(`HTTP ${response.status} for ${url}`);
        } else {
          again = check(text, asked);
          why = 'the server is busy';
          if (again === undefined) {
            // 先写临时文件再改名：写到一半被打断，不会留下半个响应
            fs.writeFileSync(`${file}.tmp`, text);
            fs.renameSync(`${file}.tmp`, file);
            return text;
          }
        }
      } catch (error) {
        // 断线、超时可以再试；其余的直接报出来
        if (error instanceof Refused || !(error.name === 'TimeoutError' || error.cause))
          throw error;
        again = 10_000 * attempt;
        why = error.message;
      } finally {
        last = Date.now();
      }
      if (attempt === TRIES) throw new Error(`gave up after ${TRIES} tries (${why}): ${url}`);
      if (again > LONGEST_WAIT) {
        throw new Refused(`asked to wait ${Math.round(again / 60_000)} minutes, run again later`);
      }
      log(`[wiki] ${why}, waiting ${Math.round(again / 1000)} s`);
      await wait(again);
    }
  }

  /** 找到 api.php，并确认 robots.txt 允许 */
  async function open() {
    const robots = await get(new URL('/robots.txt', base).href);
    const may = (url) => {
      const { pathname, search } = new URL(url);
      if (!robotsAllow(robots, agent, pathname + search)) {
        throw new Refused(`robots.txt does not allow ${pathname}`);
      }
    };
    may(base);
    const found = apiFrom(await get(base), base);
    may(`${found}?action=query`);
    api = found;
    return api;
  }

  /** 查一次，跟着 continue 取完；每一段的 query 依次给出 */
  async function* query(params) {
    if (!api) await open();
    let more = {};
    do {
      const url = `${api}?${new globalThis.URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        maxlag: '5',
        ...params,
        ...more,
      })}`;
      const body = JSON.parse(
        await get(url, (text, asked) => {
          let error;
          try {
            ({ error } = JSON.parse(text));
          } catch {
            throw new Refused(`not an API answer: ${url}`);
          }
          if (!error) return undefined;
          if (error.code === 'maxlag' || error.code === 'ratelimited') return asked || 10_000;
          if (['readapidenied', 'blocked', 'permissiondenied'].includes(error.code)) {
            throw new Refused(`${error.code}: ${error.info}`);
          }
          throw new Error(`${error.code}: ${error.info}`);
        }),
      );
      if (body.warnings) log(`[wiki] warnings: ${JSON.stringify(body.warnings)}`);
      if (body.query) yield body.query;
      more = body.continue;
    } while (more);
  }

  return { open, query, counts };
}
