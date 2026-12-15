/**
 * 估价粘贴文本里“带固定结构”的格式：击杀报告、战利品记录、合同物品（含 BPC）。
 *
 * 跨语言原则：物品名不在这里处理（名称表含全部语言，见 findTypeByExactName），
 * 这里只认结构。能靠结构（日期头、`标签: 数字`、`数量 x 名称`、列位置）判断的一律不依赖单词；
 * 必须靠单词的地方（掉落/摧毁段标题、BPC 标记）放进下面的标记表，目前只有英文与简体中文，
 * 认不出的语言会退回“未知段 / 非 BPC”，不会误判成别的东西。要补语言，往表里加正则即可。
 */

export type KillmailSection = 'destroyed' | 'dropped' | 'unknown';

/** 掉落 / 摧毁段标题的语言标记；先命中 dropped 再命中 destroyed */
const DROPPED_MARKERS = [/dropped/i, /掉落/];
const DESTROYED_MARKERS = [/destroyed/i, /摧毁|损毁|被毁/];

/** 合同“详情”列里的 BPC 标记（仅在详情列里匹配） */
const BPC_MARKERS = [/blueprint copy/i, /蓝图拷贝|蓝图复制|蓝图副本/];
/** 原版标记；认不出的语言靠“只有 ME、TE 两个数字”判断 */
const BPO_MARKERS = [/original blueprint/i];

/**
 * 数量解析。小数识别移植自 go-evepraisal 的 utils.go splitDecimal
 * （https://github.com/steven-cmy/go-evepraisal，MIT License, Copyright (c) 2017 Kevin McDonald）：
 * 倒数第 2 或第 3 个字符是分隔符时它是小数点，小数部分舍去；否则所有分隔符都是千分位。
 */
const QUANTITY_SEPARATORS = new Set([',', '.', "'", '’', ' ', '\u00a0', '\u202f', '\u3000']);
const splitDecimal = (value: string): string => {
  const chars = [...value];
  if (chars.length > 3 && QUANTITY_SEPARATORS.has(chars[chars.length - 3]!)) {
    return chars.slice(0, -3).join('');
  }
  if (chars.length > 2 && QUANTITY_SEPARATORS.has(chars[chars.length - 2]!)) {
    return chars.slice(0, -2).join('');
  }
  return value;
};
export function parseQuantity(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) {
    return undefined;
  }
  // 只接受数字与数量分隔符；带单位（例如体积单元格）的不是数量
  if (!/^[\d,'’.\s\u00a0\u202f\u3000]+$/.test(trimmed)) {
    return undefined;
  }
  const cleaned = splitDecimal(trimmed).replace(/[,'’.\s　]/g, '');
  if (!/^\d+$/.test(cleaned)) {
    return undefined;
  }
  const value = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

export interface FormatLine {
  raw: string;
  name: string;
  quantity: number;
  /** 击杀报告里的段 */
  section?: KillmailSection;
}

// ---------- 击杀报告 ----------

const KILLMAIL_DATE = /^\d{4}[./-]\d{2}[./-]\d{2} \d{2}:\d{2}(?::\d{2})?$/;
/** `键: 值`：键里没有逗号，和 `物品, Qty: 3` 区分开 */
const KILLMAIL_FIELD = /^[^:,]+:\s*\S/;
/** 段标题：整行以冒号结尾 */
const KILLMAIL_HEADER = /^[^:]+:$/;
/** `名称[, 标签: 数量][ (位置)]`：标签是什么语言无所谓 */
const KILLMAIL_ITEM = /^(.+?)(?:,\s*[^,:()]+:\s*([\d.,'’]+))?(?:\s*\(([^()]+)\))?$/;

const sectionOf = (header: string): KillmailSection => {
  if (DROPPED_MARKERS.some((marker) => marker.test(header))) {
    return 'dropped';
  }
  if (DESTROYED_MARKERS.some((marker) => marker.test(header))) {
    return 'destroyed';
  }
  return 'unknown';
};

/** 整段文本是击杀报告（第一个非空行是日期头）时返回物品行，否则返回 undefined */
export function parseKillmail(text: string): FormatLine[] | undefined {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const first = lines.find((line) => line);
  if (!first || !KILLMAIL_DATE.test(first)) {
    return undefined;
  }

  const items: FormatLine[] = [];
  let section: KillmailSection | undefined;
  for (const line of lines) {
    if (!line || line === first) {
      continue;
    }
    if (KILLMAIL_HEADER.test(line)) {
      section = sectionOf(line);
      continue;
    }
    // 受害者、参与者的 `键: 值` 在任何段里都不是物品
    if (KILLMAIL_FIELD.test(line) || section === undefined) {
      continue;
    }
    const match = KILLMAIL_ITEM.exec(line);
    if (!match) {
      continue;
    }
    const quantity = match[2] === undefined ? 1 : (parseQuantity(match[2]) ?? 1);
    items.push({ raw: line, name: match[1]!.trim(), quantity, section });
  }
  return items;
}

// ---------- 战利品记录 ----------

/** `03:21:19 玩家 has looted 5 x 物品`：时间开头，第一个 `数量 x 名称` 之后是物品 */
const LOOT_LINE = /^\[?\d{1,2}:\d{2}:\d{2}\]?\s+.+?\s(\d[\d,.'’ \u00a0\u202f]*)\s*[x×]\s+(.+)$/;
/** 制表符版：`日期时间\t角色\t物品\t数量\t分组` */
const LOOT_TAB = /^\d{4}[./-]\d{2}[./-]\d{2} \d{2}:\d{2}(?::\d{2})?\t[^\t]*\t([^\t]+)\t([^\t]+)/;
const DATE_ONLY_TAB = /^\d{4}\.\d{2}\.\d{2}\t/;
const DATETIME_TAB = /^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}(?::\d{2})?\t/;
const WALLET_AMOUNT = /^-?[\d.,'’\s\u00a0\u202f]+\s*(?:ISK|AUR)$/i;

/**
 * 账本与钱包行（移植 go-evepraisal 的 mining_ledger.go / moon_ledger.go / wallet.go 列规则，
 * MIT License, Copyright (c) 2017 Kevin McDonald）：
 * - 行首只有日期 + 制表符：采矿账本第 2 列是名称、第 3 列是数量；月矿账本第 4 列是名称、第 5 列是数量
 * - 行首日期时间 + 制表符的钱包交易明细：名称在第 2 列、价格第 3 列、数量第 4 列、金额第 5 列
 */
function parseLedgerOrWallet(line: string): FormatLine | undefined {
  if (DATE_ONLY_TAB.test(line)) {
    const columns = line.split('\t').map((column) => column.trim());
    if (columns.length >= 4) {
      const moonQuantity = columns.length >= 5 ? parseQuantity(columns[4] ?? '') : undefined;
      if (
        moonQuantity !== undefined &&
        columns[3] &&
        /\p{L}/u.test(columns[3]) &&
        parseQuantity(columns[2] ?? '') === undefined
      ) {
        return { raw: line, name: columns[3], quantity: moonQuantity };
      }
      const quantity = parseQuantity(columns[2] ?? '');
      if (columns[1] && quantity !== undefined) {
        return { raw: line, name: columns[1], quantity };
      }
    }
  }
  if (DATETIME_TAB.test(line)) {
    const columns = line.split('\t').map((column) => column.trim());
    const quantity = columns.length >= 6 ? parseQuantity(columns[3] ?? '') : undefined;
    if (
      quantity !== undefined &&
      columns[1] &&
      WALLET_AMOUNT.test(columns[2] ?? '') &&
      WALLET_AMOUNT.test(columns[4] ?? '')
    ) {
      return { raw: line, name: columns[1], quantity };
    }
  }
  return undefined;
}

export function parseLootLine(line: string): FormatLine | undefined {
  const ledger = parseLedgerOrWallet(line);
  if (ledger) {
    return ledger;
  }
  const tab = LOOT_TAB.exec(line);
  if (tab) {
    const quantity = parseQuantity(tab[2]!);
    return quantity === undefined ? undefined : { raw: line, name: tab[1]!.trim(), quantity };
  }
  const match = LOOT_LINE.exec(line);
  if (!match) {
    return undefined;
  }
  const quantity = parseQuantity(match[1]!);
  return quantity === undefined ? undefined : { raw: line, name: match[2]!.trim(), quantity };
}

/** 战利品记录的表头（下一行是制表符版数据行时才算表头，其余制表符行不受影响） */
export const isLootHeader = (line: string, next: string | undefined): boolean =>
  line.split('\t').length >= 4 && !/\d/.test(line) && next !== undefined && LOOT_TAB.test(next);

// ---------- 合同物品 ----------

/** 详情列里的 `标签: 数字` 字段（运行数、材料等级、生产力等级） */
const LABELLED_NUMBER = /[^-–:]+:\s*(\d+)/g;

/**
 * 合同详情列：`BLUEPRINT COPY - Runs: 9 - Material Level: 29 - Productivity Level: 0`。
 * 命中语言标记，或者恰好有三个 `标签: 数字`（运行数、ME、TE，与语言无关）就是 BPC；
 * 流程数取第一个数字，只有标记没有数字时按 1。
 */
export function parseContractDetails(details: string): {
  bpc: boolean;
  bpo?: boolean;
  bpcRuns?: number;
  bpcMe?: number;
} {
  const numbers = [...details.matchAll(LABELLED_NUMBER)].map((match) => Number(match[1]));
  const marked = BPC_MARKERS.some((marker) => marker.test(details));
  if (!marked && numbers.length !== 3) {
    const original = numbers.length === 2 || BPO_MARKERS.some((marker) => marker.test(details));
    return { bpc: false, ...(original && { bpo: true }) };
  }
  const runs = numbers[0];
  // 三个数字依次是运行数、材料等级（ME）、生产力等级（TE）
  return {
    bpc: true,
    bpcRuns: runs !== undefined && runs > 0 ? runs : 1,
    ...(numbers.length === 3 && { bpcMe: numbers[1] }),
  };
}
