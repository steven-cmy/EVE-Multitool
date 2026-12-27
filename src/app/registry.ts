/**
 * 工具注册表：顶栏和首页都从这里生成。
 * 入口由各模块的清单（manifest.nav）登记，这里只负责汇总、排序和查询；
 * 新增工具 = 新建模块并在 app/modules.ts 里加上它的清单。
 */
import {
  groups,
  toolSections,
  type GroupId,
  type Tool,
  type ToolSection,
} from '@/core/modules/manifest';
import type { ToolIconName } from '@/core/modules/toolIcons';
import { manifests } from '@/app/modules';

export { groups, toolSections };
export type { GroupId, Tool, ToolSection };

/** 全部工具入口，顺序就是顶栏和首页的顺序（按清单里的 order） */
export const tools: Tool[] = manifests
  .flatMap((manifest) => manifest.nav ?? [])
  .sort((a, b) => a.order - b.order);

export const toolsIn = (group: GroupId) => tools.filter((tool) => tool.group === group);

export const toolForRoute = (name: unknown) =>
  tools.find((tool) => tool.route === name || tool.subRoutes?.includes(name as string));

export interface ToolBlock {
  /** null：不属于任何段，不显示段标题 */
  section: ToolSection | null;
  tools: Tool[];
}

/** 把一组工具按段分块：未分段的在前，其余按 `toolSections` 的固定顺序，空段不出现 */
export const blocksOf = (list: Tool[]): ToolBlock[] => {
  const blocks: ToolBlock[] = [{ section: null, tools: list.filter((tool) => !tool.section) }];
  for (const section of toolSections) {
    blocks.push({ section, tools: list.filter((tool) => tool.section === section) });
  }
  return blocks.filter((block) => block.tools.length > 0);
};

/** 外部站点：不是本站路由，顶栏和首页各给一个入口，在新标签页打开 */
export interface ExternalLink {
  id: string;
  url: string;
  /** 顶栏里的名称 */
  title: string;
  card: { title: string; desc: string };
  /** 同 `Tool.icon` */
  icon: ToolIconName;
}

export const externalLinks: ExternalLink[] = [
  {
    id: 'fitdle',
    url: 'https://fitdle.itworks.cc/',
    title: 'nav.external.fitdle',
    card: { title: 'home.external.fitdle.title', desc: 'home.external.fitdle.desc' },
    icon: 'question',
  },
];
