#!/usr/bin/env node
/**
 * 把 wiki 写的触发关系整理成 src/modules/dungeon/data/escalations.json：哪个站点可能触发哪个远征。
 *
 * 用法和 build.mjs 一样：先 `npm run sde:index`，原文放到 dungeon-wiki/，然后
 * `node scripts/dungeon-wiki/escalations.mjs`。手动跑，不进构建。
 */
import fs from 'node:fs';
import path from 'node:path';
import { linkEscalations, plainName } from './escalate.mjs';

const OUT = path.join('src', 'modules', 'dungeon', 'data', 'escalations.json');
/** SDE 的 archetypes：远征 */
const EXPEDITION = 31;

const pages = fs
  .readFileSync(path.join('dungeon-wiki', 'pages.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const list = JSON.parse(fs.readFileSync(path.join('public', 'sde', 'dungeons.json'), 'utf8'));

/** 英文名 → 同名的几个站点 */
const sites = new Map();
for (const [id, name, kind] of list.sites) {
  const { en } = list.names[name];
  if (!sites.has(en)) sites.set(en, []);
  sites.get(en).push({ id, kind });
}
const known = new Map([...sites.keys()].map((name) => [plainName(name), name]));
/** 同名的既有扫出来的也有远征触发的：触发别人的取前一种，被触发的取后一种 */
const pick = (name, expedition) => {
  const same = sites.get(name);
  return (same.find(({ kind }) => (kind === EXPEDITION) === expedition) ?? same[0]).id;
};

const used = [];
const pageIndex = (page) => {
  const at = used.indexOf(page);
  return at < 0 ? used.push(page) - 1 : at;
};
const links = linkEscalations(pages, known)
  .map(({ from, to, pages: said, both }) => ({
    from: pick(from, false),
    to: pick(to, true),
    ...(!both && { checked: false }),
    pages: said.map(pageIndex),
  }))
  .sort((a, b) => a.from - b.from || a.to - b.to);
const content = {
  pages: used.map(({ title, url, revision, timestamp }) => ({ title, url, revision, timestamp })),
  links,
};
fs.writeFileSync(OUT, `${JSON.stringify(content)}\n`);
console.log(
  `links: ${links.length}, both pages agree: ${links.filter((link) => !('checked' in link)).length}`,
);
