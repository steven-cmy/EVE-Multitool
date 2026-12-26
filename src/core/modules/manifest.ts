import type { RouteRecordRaw, Router } from 'vue-router';
import type { ToolIconName } from './toolIcons';
import type { TypeTabDef } from './typeTabs';

/**
 * 模块清单（manifest）：每个模块一份，是模块对外的“说明书”。
 * 顶栏/首页的入口、路由、物品详情页的标签都由这里登记；
 * `app` 只认清单，不认识模块里的具体文件。
 */

/** 顶栏分组：顺序就是顶栏和首页的顺序。menu 分组在顶栏是下拉菜单，其余分组的工具直接排在顶栏 */
export const groups = [
  { id: 'items', menu: false },
  { id: 'appraisal', menu: false },
  { id: 'production', menu: true, title: 'nav.production' },
  { id: 'combat', menu: true, title: 'nav.combat' },
  { id: 'navigation', menu: true, title: 'nav.navigation' },
  { id: 'time', menu: false },
  { id: 'reference', menu: false },
] as const;

export type GroupId = (typeof groups)[number]['id'];

/**
 * 下拉菜单里的小标题，顺序固定。工业按产业链分：材料 → 工业 → 计划；装配与战斗分成配置和战斗。
 * 研究、复制、发明、逆向、反应都是「工业」页里的活动，不再各占一个菜单项。
 * 工具没上线就不注册，某一段没有已上线的工具时整段不显示。
 */
export const toolSections = ['materials', 'manufacturing', 'planning', 'setup', 'battle'] as const;
export type ToolSection = (typeof toolSections)[number];

/** 一个工具入口（顶栏项 + 首页卡片） */
export interface Tool {
  /** 路由名，也是工具的标识 */
  route: string;
  group: GroupId;
  /** 顶栏里的名称 */
  title: string;
  card: { title: string; desc: string };
  /** 首页和菜单的图标：游戏客户端的界面图标（见 `toolIcons.ts`），各工具不重复 */
  icon: ToolIconName;
  /** 在所属菜单里属于哪一段；不写表示不分段 */
  section?: ToolSection;
  /** 同属这个工具的子页面路由名，用于高亮 */
  subRoutes?: string[];
  /** 同一分组/分段内的排序，数字小的在前 */
  order: number;
}

/** 启动时交给模块的东西 */
export interface ModuleContext {
  router: Router;
}

export interface ModuleManifest {
  /** 模块标识，等于它的目录名 */
  id: string;
  /** 本模块的路由（路径和路由名是对外承诺，不要改） */
  routes: RouteRecordRaw[];
  /** 顶栏与首页入口；没有入口的模块（如角色页）留空 */
  nav?: Tool[];
  /** 登记到物品详情页的标签 */
  typeTabs?: TypeTabDef[];
  /** 应用挂载后调用一次（pinia 已就绪），用来做模块自己的启动工作；失败只记日志，不影响其他模块 */
  setup?: (ctx: ModuleContext) => void | Promise<void>;
}

export const defineModule = (manifest: ModuleManifest): ModuleManifest => manifest;
