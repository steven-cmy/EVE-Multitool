/**
 * 从 EVE University Wiki 找出写了副本刷怪的页面，把原文收下来。不解析怪表：表格怎么写要看过真实页面才知道。
 *
 * 找页面有三条路，合起来去重：
 *  1. SDE 里站点和任务的英文名，直接当页名查（跟着重定向）；
 *  2. 这些页面用到的刷怪模板，还有哪些页面在用；
 *  3. 这些页面常见的分类，里面还有哪些页面。
 */
import { BATCH } from './wiki.mjs';

/** 模板名里有这些字的当作刷怪模板 */
const RATS = /npc|rat\b|rats|spawn|wave|enem|hostile/i;
/** 怪表里的一行：真正写了刷怪的页面才有。上面那些还包括样式、预计数量等 */
const RAT_ROWS = ['NPCTableRow', 'Npctr'];
/** 至少这么多个按名字找到的页面都用到，才顺着模板或分类往外找 */
const COMMON = 3;
/** 分类里至少这么大一部分是写了刷怪模板的页面才收，免得把活动、新闻这类大分类收进来 */
const MOSTLY = 0.5;
/** 总数超过这个说明找偏了，停下来看 */
export const MOST_PAGES = 3500;

const chunks = (list, size = BATCH) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) =>
    list.slice(i * size, (i + 1) * size),
  );
/** 页名里不能有的字符 */
const isTitle = (name) => !!name && !/[#<>[\]|{}_]/.test(name) && !name.startsWith(':');
const titleOf = (name) => {
  const text = name.replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** 原文里用到的模板名 */
export function templatesIn(text) {
  const found = new Set();
  for (const [, name] of text.matchAll(/\{\{\s*([^{}|<>#[\]\n]+?)\s*(?=\||\}\}|\n)/g)) {
    // {{PAGENAME}}、{{lc:…}}、{{:页面}} 这类不是模板
    if (!name.includes(':') && !/^[A-Z]+$/.test(name)) found.add(titleOf(name));
  }
  return found;
}
/** 原文里写的分类 */
export const categoriesIn = (text) =>
  new Set([...text.matchAll(/\[\[\s*Category\s*:\s*([^\]|]+)/gi)].map(([, name]) => titleOf(name)));

const CONTENT = {
  prop: 'revisions|info',
  rvprop: 'ids|timestamp|content',
  rvslots: 'main',
  inprop: 'url',
};

export async function collect({ client, names, log = console.log }) {
  /** pageid → 页面 */
  const pages = new Map();
  const keep = (page, why, name) => {
    const revision = page.revisions?.[0];
    if (!revision || page.missing || page.invalid) return;
    const known = pages.get(page.pageid) ?? {
      id: page.pageid,
      title: page.title,
      url: page.fullurl,
      revision: revision.revid,
      timestamp: revision.timestamp,
      why: [],
      names: [],
      text: revision.slots.main.content,
    };
    if (!known.why.includes(why)) known.why.push(why);
    if (name && !known.names.includes(name)) known.names.push(name);
    pages.set(page.pageid, known);
    if (pages.size > MOST_PAGES) throw new Error(`more than ${MOST_PAGES} pages, stopping to look`);
  };
  const read = async (params, each) => {
    for await (const query of client.query({ ...CONTENT, ...params })) each(query);
  };

  /** 没有同名页面的 */
  const missing = {};
  for (const [why, list] of Object.entries(names)) {
    const left = new Set(list.filter(isTitle));
    for (const batch of chunks([...left])) {
      await read({ titles: batch.join('|'), redirects: '1' }, (query) => {
        // 查的名字 → 最后落到的页名，可能先改写法再重定向
        const next = new Map(
          [...(query.normalized ?? []), ...(query.redirects ?? [])].map(({ from, to }) => [
            from,
            to,
          ]),
        );
        const byTitle = new Map((query.pages ?? []).map((page) => [page.title, page]));
        for (const name of batch) {
          let title = name;
          for (let i = 0; i < 5 && next.has(title); i++) title = next.get(title);
          const page = byTitle.get(title);
          if (page?.revisions) {
            keep(page, why, name);
            left.delete(name);
          }
        }
      });
    }
    missing[why] = [...left].sort();
    log(`[wiki] ${why}: ${list.length - left.size} of ${list.length} names have a page`);
  }

  const tally = (find) => {
    const uses = new Map();
    for (const { text } of pages.values()) {
      for (const name of find(text)) uses.set(name, (uses.get(name) ?? 0) + 1);
    }
    return new Map([...uses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
  };
  const more = async (why, ids) => {
    const list = [...ids].filter((id) => !pages.has(id));
    for (const batch of chunks(list)) {
      await read({ pageids: batch.join('|') }, ({ pages: found = [] }) =>
        found.forEach((page) => keep(page, why)),
      );
    }
    return list.length;
  };

  const followed = [];
  for (const [name, count] of tally(templatesIn)) {
    if (count < COMMON || !RATS.test(name)) continue;
    const ids = new Set();
    for await (const { embeddedin = [] } of client.query({
      list: 'embeddedin',
      eititle: `Template:${name}`,
      einamespace: '0',
      eilimit: '500',
    })) {
      embeddedin.forEach(({ pageid }) => ids.add(pageid));
    }
    followed.push({ template: name, pages: ids.size, added: await more('template', ids) });
  }
  // 只看写了刷怪模板的页面在哪些分类里，免得顺着无关的分类走远
  const rats = new Set(followed.map(({ template }) => template));
  const sources = [...pages.values()].filter(({ text }) =>
    [...templatesIn(text)].some((name) => rats.has(name)),
  );
  const ratPages = new Set(sources.map(({ id }) => id));
  const categories = new Map();
  for (const { text } of sources) {
    for (const name of categoriesIn(text)) categories.set(name, (categories.get(name) ?? 0) + 1);
  }
  for (const [name, count] of [...categories].sort((a, b) => b[1] - a[1])) {
    if (count < COMMON) continue;
    const ids = new Set();
    for await (const { categorymembers = [] } of client.query({
      list: 'categorymembers',
      cmtitle: `Category:${name}`,
      cmnamespace: '0',
      cmlimit: '500',
    })) {
      categorymembers.forEach(({ pageid }) => ids.add(pageid));
    }
    const share = [...ids].filter((id) => ratPages.has(id)).length / ids.size;
    followed.push(
      share < MOSTLY
        ? {
            category: name,
            pages: ids.size,
            skipped: `${Math.round(share * 100)}% have rat tables`,
          }
        : { category: name, pages: ids.size, added: await more('category', ids) },
    );
  }

  // 模板自己的原文：参数是什么意思要看它
  const uses = tally(templatesIn);
  const templates = [];
  const readTemplates = async (titles) => {
    for (const batch of chunks(titles)) {
      await read({ titles: batch.join('|'), redirects: '1' }, ({ pages: found = [] }) => {
        for (const { title, revisions, fullurl } of found) {
          if (!revisions || templates.some((known) => known.title === title)) continue;
          const [{ revid, timestamp, slots }] = revisions;
          templates.push({
            title,
            url: fullurl,
            revision: revid,
            timestamp,
            text: slots.main.content,
          });
        }
      });
    }
  };
  await readTemplates([...uses.keys()].filter(isTitle).map((name) => `Template:${name}`));
  const modules = new Set(
    templates.flatMap(({ text }) =>
      [...text.matchAll(/#invoke:\s*([^|}\n]+)/g)].map(([, name]) => `Module:${titleOf(name)}`),
    ),
  );
  await readTemplates([...modules].filter((title) => isTitle(title)));

  let site;
  for await (const query of client.query({ meta: 'siteinfo', siprop: 'general|rightsinfo' })) {
    site = {
      name: query.general?.sitename,
      generator: query.general?.generator,
      ...query.rightsinfo,
    };
  }
  return {
    site,
    pages: [...pages.values()].sort((a, b) => a.id - b.id),
    templates: templates.sort((a, b) => (a.title < b.title ? -1 : 1)),
    report: {
      pages: pages.size,
      withRatRows: [...pages.values()].filter(({ text }) => {
        const used = templatesIn(text);
        return RAT_ROWS.some((name) => used.has(name));
      }).length,
      templates: Object.fromEntries(uses),
      followed,
      missing,
    },
  };
}
