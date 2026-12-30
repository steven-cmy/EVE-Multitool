/**
 * 本应用会向 CCP 申请的 ESI scope。默认只读；写权限（游戏内路点、角色装配、邮件、舰队 MOTD）
 * 只在用户用到对应功能时才申请。
 * 采用增量授权：登录时默认只要技能，其余在对应工具里点“导入”时才申请。
 */

export const SCOPE_SKILLS = 'esi-skills.read_skills.v1';
export const SCOPE_BLUEPRINTS = 'esi-characters.read_blueprints.v1';
export const SCOPE_ASSETS = 'esi-assets.read_assets.v1';
export const SCOPE_JOBS = 'esi-industry.read_character_jobs.v1';
export const SCOPE_STRUCTURES = 'esi-universe.read_structures.v1';
/** 读玩家建筑的市场订单（`GET /markets/structures/{id}`，还要求角色有进入该建筑的权限） */
export const SCOPE_STRUCTURE_MARKETS = 'esi-markets.structure_markets.v1';
/** 读自己的挂单（用来找出自己在哪些建筑里有订单） */
export const SCOPE_CHARACTER_ORDERS = 'esi-markets.read_character_orders.v1';
export const SCOPE_LOCATION = 'esi-location.read_location.v1';
/** 读当前驾驶的舰船（日志分析里按当前配装算理论 DPS；配装本身读资产） */
export const SCOPE_SHIP = 'esi-location.read_ship_type.v1';
/** 读角色是否在线（星图导航，下线时停止读取位置） */
export const SCOPE_ONLINE = 'esi-location.read_online.v1';
/** 读跳跃疲劳（星图导航） */
export const SCOPE_FATIGUE = 'esi-characters.read_fatigue.v1';
/** 行星开发殖民地（只读：只用 GET /characters/{id}/planets 与其详情，不调用任何写入口） */
export const SCOPE_PLANETS = 'esi-planets.manage_planets.v1';

/** 读克隆体（家和跳跃克隆的位置，`GET /characters/{id}/clones`） */
export const SCOPE_CLONES = 'esi-clones.read_clones.v1';
/** 读自己的合同（`GET /characters/{id}/contracts`，星图里按起点位置汇总） */
export const SCOPE_CONTRACTS = 'esi-contracts.read_character_contracts.v1';

/** 按名称搜索角色看得到的玩家建筑（`GET /characters/{id}/search`，星图的跳跃规划里找能停靠的建筑） */
export const SCOPE_SEARCH_STRUCTURES = 'esi-search.search_structures.v1';

/** 读角色对 NPC 的声望（星图的“按声望”和代理人） */
export const SCOPE_STANDINGS = 'esi-characters.read_standings.v1';
/** 读个人、军团、联盟的联系人（星图的“按声望”） */
export const SCOPE_CONTACTS = 'esi-characters.read_contacts.v1';
export const SCOPE_CORPORATION_CONTACTS = 'esi-corporations.read_contacts.v1';
export const SCOPE_ALLIANCE_CONTACTS = 'esi-alliances.read_contacts.v1';
/** 读所在舰队的成员（星图；只有舰队老板读得到） */
export const SCOPE_FLEET = 'esi-fleets.read_fleet.v1';
/** 改舰队设置（`PUT /fleets/{id}`，文本编辑器写舰队 MOTD；只有舰队老板能改），只在写入时申请 */
export const SCOPE_FLEET_WRITE = 'esi-fleets.write_fleet.v1';
/** 读军团成员的位置（星图；还要求游戏内职权 Director） */
export const SCOPE_CORPORATION_MEMBERS = 'esi-corporations.track_members.v1';
/** 读军团资产（星图；还要求游戏内职权 Director） */
export const SCOPE_CORPORATION_ASSETS = 'esi-assets.read_corporation_assets.v1';

/** 写游戏内自动导航路点（`POST /ui/autopilot/waypoint/`），只在发送路点时申请 */
export const SCOPE_WAYPOINT = 'esi-ui.write_waypoint.v1';

/** 在游戏里打开合同、资料或新邮件窗口（`POST /ui/openwindow/…`），只在点「在游戏里打开」时申请 */
export const SCOPE_OPEN_WINDOW = 'esi-ui.open_window.v1';

/** 直接发送游戏内邮件（`POST /characters/{id}/mail`），只在文本编辑器里点「直接发送」时申请 */
export const SCOPE_MAIL_SEND = 'esi-mail.send_mail.v1';

/** 读角色保存在游戏里的装配 */
export const SCOPE_FITTINGS_READ = 'esi-fittings.read_fittings.v1';
/** 新建、删除角色保存在游戏里的装配，只在保存或删除时申请 */
export const SCOPE_FITTINGS_WRITE = 'esi-fittings.write_fittings.v1';

/** 登录入口的默认 scope */
export const DEFAULT_SCOPES = [SCOPE_SKILLS] as const;

export interface ScopeInfo {
  scope: string;
  /** i18n 键：说明这个 scope 用来做什么 */
  desc: string;
}

export const SCOPE_CATALOG: readonly ScopeInfo[] = [
  { scope: SCOPE_SKILLS, desc: 'sso.scopes.skills' },
  { scope: SCOPE_BLUEPRINTS, desc: 'sso.scopes.blueprints' },
  { scope: SCOPE_ASSETS, desc: 'sso.scopes.assets' },
  { scope: SCOPE_JOBS, desc: 'sso.scopes.jobs' },
  { scope: SCOPE_STRUCTURES, desc: 'sso.scopes.structures' },
  { scope: SCOPE_STRUCTURE_MARKETS, desc: 'sso.scopes.structureMarkets' },
  { scope: SCOPE_CHARACTER_ORDERS, desc: 'sso.scopes.characterOrders' },
  { scope: SCOPE_LOCATION, desc: 'sso.scopes.location' },
  { scope: SCOPE_SHIP, desc: 'sso.scopes.ship' },
  { scope: SCOPE_ONLINE, desc: 'sso.scopes.online' },
  { scope: SCOPE_FATIGUE, desc: 'sso.scopes.fatigue' },
  { scope: SCOPE_PLANETS, desc: 'sso.scopes.planets' },
  { scope: SCOPE_CLONES, desc: 'sso.scopes.clones' },
  { scope: SCOPE_CONTRACTS, desc: 'sso.scopes.contracts' },
  { scope: SCOPE_SEARCH_STRUCTURES, desc: 'sso.scopes.searchStructures' },
  { scope: SCOPE_STANDINGS, desc: 'sso.scopes.standings' },
  { scope: SCOPE_CONTACTS, desc: 'sso.scopes.contacts' },
  { scope: SCOPE_CORPORATION_CONTACTS, desc: 'sso.scopes.corporationContacts' },
  { scope: SCOPE_ALLIANCE_CONTACTS, desc: 'sso.scopes.allianceContacts' },
  { scope: SCOPE_FLEET, desc: 'sso.scopes.fleet' },
  { scope: SCOPE_FLEET_WRITE, desc: 'sso.scopes.fleetWrite' },
  { scope: SCOPE_CORPORATION_MEMBERS, desc: 'sso.scopes.corporationMembers' },
  { scope: SCOPE_CORPORATION_ASSETS, desc: 'sso.scopes.corporationAssets' },
  { scope: SCOPE_WAYPOINT, desc: 'sso.scopes.waypoint' },
  { scope: SCOPE_OPEN_WINDOW, desc: 'sso.scopes.openWindow' },
  { scope: SCOPE_MAIL_SEND, desc: 'sso.scopes.mailSend' },
  { scope: SCOPE_FITTINGS_READ, desc: 'sso.scopes.fittingsRead' },
  { scope: SCOPE_FITTINGS_WRITE, desc: 'sso.scopes.fittingsWrite' },
];

const ALLOWED = new Set(SCOPE_CATALOG.map((entry) => entry.scope));

/** 把调用方传来的 scope 清洗成白名单内、去重、排序的列表（拒绝任何不在目录里的 scope） */
export const normalizeScopes = (input: string | readonly string[] | undefined): string[] => {
  const list = typeof input === 'string' ? input.split(/[\s,]+/) : [...(input ?? [])];
  const wanted = list.filter((scope) => ALLOWED.has(scope));
  const result = [...new Set(wanted.length > 0 ? wanted : DEFAULT_SCOPES)];
  return result.sort();
};
