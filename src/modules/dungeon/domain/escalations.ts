import type { Site } from './data';
import type { WikiPage } from './spawns';

/** data/escalations.json，由 scripts/dungeon-wiki/escalations.mjs 从 wiki 页面整理 */
export interface EscalationsFile {
  pages: WikiPage[];
  /** `from` 可能触发 `to`，都是站点编号；`checked` 是 false 的只有一边的页面写了 */
  links: { from: number; to: number; checked?: false; pages: number[] }[];
}
export interface Escalation {
  site: Site;
  checked: boolean;
}
export interface Escalations {
  /** 它可能触发的远征 */
  to: Escalation[];
  /** 可能触发它的站点 */
  from: Escalation[];
  /** 依据的 wiki 页面 */
  pages: WikiPage[];
}

/** SDE 的 archetypes：远征 */
const EXPEDITION = 31;

/** wiki 按名字写，所以同名的几个版本都算；扫出来的同名站点不是触发来的，不列 `from` */
export function escalationsOf(
  { pages, links }: EscalationsFile,
  sites: readonly Site[],
  self: Site,
): Escalations {
  const byID = new Map(sites.map((site) => [site.id, site]));
  const out: Escalations = { to: [], from: [], pages: [] };
  const used = new Set<number>();
  for (const { from, to, checked = true, pages: said } of links) {
    const [source, target] = [byID.get(from), byID.get(to)];
    if (!source || !target) continue;
    const forward = source.name.en === self.name.en;
    const back =
      target.name.en === self.name.en && (self.kind === EXPEDITION || target.kind !== EXPEDITION);
    if (forward) out.to.push({ site: target, checked });
    if (back) out.from.push({ site: source, checked });
    if (forward || back) for (const page of said) used.add(page);
  }
  out.pages = [...used].flatMap((page) => pages[page] ?? []);
  return out;
}
