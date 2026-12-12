/** 游戏战斗日志解析产物。纯数据，不含界面与网络。 */

export type EventKind =
  | 'dmgOut'
  | 'dmgIn'
  | 'missOut'
  | 'missIn'
  | 'repOut'
  | 'repIn'
  | 'capOut'
  | 'capIn'
  | 'neutOut'
  | 'neutIn'
  | 'nosOut'
  | 'nosIn'
  | 'ewarOut'
  | 'ewarIn'
  | 'ewarOther'
  | 'bounty';

export type HitQuality = 'wrecks' | 'smashes' | 'penetrates' | 'hits' | 'glances' | 'grazes';
export type RepLayer = 'shield' | 'armor' | 'hull';
export type EwarType = 'scram' | 'disrupt' | 'ecm';

/** 日志里对手/队友的标记，字段按能读到的填。本地化名称一律取 hint 里的英文名。 */
export interface LogActor {
  /** 原样名字（飞行员名，或只有舰船名/NPC 名时就是那个名字）。 */
  name: string;
  ticker?: string;
  alliance?: string;
  ship?: string;
  /** NPC 喊话文本（⌈…⌋），名字字段里是整句话。 */
  speech?: boolean;
  /** 无人机的主人（“X belonging to Y”）。 */
  owner?: string;
}

export interface LogEvent {
  /** 毫秒，UTC（日志时间已核对为 UTC）。 */
  t: number;
  /** 文件内顺序，同一秒内用它保序。 */
  seq: number;
  kind: EventKind;
  amount?: number;
  /** 结构类目标被偏转掉的伤害（日志 “(N deflected)”）。 */
  deflected?: number;
  quality?: HitQuality;
  layer?: RepLayer;
  ewar?: EwarType;
  who?: LogActor;
  /** 第三方点/断跃（ewarOther）里被点的一方；who 是施加者。 */
  victim?: LogActor;
  /** 武器/模块名（英文名；本地化客户端取 hint）。 */
  module?: string;
}

export interface LogHeader {
  /** 听者角色名；部分文件没有 Listener 行。 */
  listenerName?: string;
  /** 取自文件名后缀。 */
  listenerId?: number;
  /** 会话开始，毫秒 UTC。 */
  sessionStart?: number;
  /** 由头部标签推断的客户端语言。 */
  lang?: LogLang;
}

export type LogLang = 'en' | 'zh';

export interface ParsedLog extends LogHeader {
  fileName?: string;
  events: LogEvent[];
  /** 未识别的 combat 行，键为去掉数字后的模板，值为出现次数。 */
  unknown: Map<string, number>;
  /** 各行类型（combat/notify/…）的行数，用来说明忽略了什么。 */
  lineTypes: Map<string, number>;
  /** 同一文件里出现了多段头部（重复登录）。 */
  headerCount: number;
  /** 既没有听者名也没有文件名 ID：未登录会话，没有分析价值。 */
  anonymous: boolean;
}
