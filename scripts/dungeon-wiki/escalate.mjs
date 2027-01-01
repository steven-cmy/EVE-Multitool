/**
 * 页面里写的触发关系：哪个站点会触发哪个远征。两种写法都认：站点页写“escalates to”，远征页写“Escalates from”。
 */

/** 只留页面名：去掉章节、显示文字、括号里的补充 */
export const plainName = (title) =>
  title
    .split(/[#|]/)[0]
    .replace(/\([^()]*\)/g, ' ')
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim()
    .toLowerCase();

const LINK = /\[\[([^\]]+)\]\]/g;
/** 一个或几个并列的链接，“[[A]], [[B]] or [[C]]” */
const LINKS = String.raw`(?:<br\s*/?>|the\b|an?\b|either\b|'|"|:|\s)*((?:\[\[[^\]]+\]\](?:<br\s*/?>|'|"|,|&|\/|or\b|and\b|\s)*)+)`;
const TO = [
  new RegExp(String.raw`escalat\w*(?:\s+\w+){0,4}?\s+(?:to|into)\b${LINKS}`, 'gi'),
  new RegExp(String.raw`expeditions?:${LINKS}`, 'gi'),
];
const FROM = new RegExp(String.raw`escalat\w*\s+from\b${LINKS}`, 'gi');
const linked = (text, pattern) =>
  [...text.matchAll(pattern)].flatMap(([, links]) => [...links.matchAll(LINK)].map(([, to]) => to));

/** 一页 → 它触发的、触发它的页面名 */
export function readEscalations(text) {
  const lines = text.replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const all = (patterns) => [
    ...new Set(lines.flatMap((line) => patterns.flatMap((p) => linked(line, p))).map(plainName)),
  ];
  return { to: all(TO), from: all([FROM]) };
}

/**
 * 各页 → [{ from, to, pages, both }]，名字都是清单里的；`pages` 是写到它的页面，`both` 表示两边的页面都写了。
 * `known`：plainName → 清单里的英文名，认不出的不收。
 */
export function linkEscalations(pages, known) {
  const links = new Map();
  for (const page of pages) {
    const names = new Set([page.title, ...page.names].map(plainName).filter((n) => known.has(n)));
    const { to, from } = readEscalations(page.text);
    for (const self of names)
      for (const [a, b, side] of [
        ...to.map((name) => [self, name, 'from']),
        ...from.map((name) => [name, self, 'to']),
      ]) {
        const [source, target] = [known.get(a), known.get(b)];
        if (!source || !target || source === target) continue;
        const key = `${source}\n${target}`;
        if (!links.has(key))
          links.set(key, { from: source, to: target, pages: new Set(), sides: new Set() });
        links.get(key).pages.add(page);
        links.get(key).sides.add(side);
      }
  }
  return [...links.values()].map(({ from, to, pages: said, sides }) => ({
    from,
    to,
    pages: [...said],
    both: sides.size > 1,
  }));
}
