/*
 * 本文件里的钱包、采矿记录、月矿记录、小数数量规则移植自 go-evepraisal
 * （https://github.com/evepraisal/go-evepraisal ，MIT License，Copyright (c) 2017 Kevin McDonald）。
 */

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
 * 数字里可能出现的分隔符：逗号、点、两种单引号、普通空格、不换行空格（含窄的）、全角空格。
 * 有的把它当千分位，有的把它当小数点，见 `dropDecimalPart`。
 */
const SEPARATORS = new Set([',', '.', "'", '’', ' ', '\u00a0', '\u202f', '\u3000']);

/**
 * 参考 go-evepraisal `utils.go` 的 `splitDecimal`：倒数第 3 个字符是分隔符时它是小数点（两位小数），
 * 否则倒数第 2 个字符是分隔符时它是小数点（一位小数），小数部分舍去；其余分隔符都是千分位。
 * `331.0` → 331，`123.12` → 123，`1,234` / `1.234` / `9'584'701` 仍是千分位。
 */
const dropDecimalPart = (text: string): string => {
  const chars = [...text];
  if (chars.length > 3 && SEPARATORS.has(chars[chars.length - 3]!)) {
    return chars.slice(0, -3).join('');
  }
  if (chars.length > 2 && SEPARATORS.has(chars[chars.length - 2]!)) {
    return chars.slice(0, -2).join('');
  }
  return text;
};

/** 数量解析：小数部分舍去，其余分隔符按千分位去掉（`,` `.` `'` 与各种空白），再取正整数 */
export function parseQuantity(raw: string): number | undefined {
  const trimmed = raw.trim();
  // 只接受数字与分隔符：带单位的单元格（`50 m3`）不是数量
  if (!/^[\d,'’.\s\u00a0\u202f\u3000]+$/.test(trimmed)) {
    return undefined;
  }
  const cleaned = dropDecimalPart(trimmed).replace(/[,'’.\s　]/g, '');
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
const LOOT_LINE = /^\[?\d{1,2}:\d{2}:\d{2}\]?\s+.+?\s(\d[\d,.'’   ]*)\s*[x×]\s+(.+)$/;
/** 制表符版：`日期时间\t角色\t物品\t数量\t分组` */
const LOOT_TAB = /^\d{4}[./-]\d{2}[./-]\d{2} \d{2}:\d{2}(?::\d{2})?\t[^\t]*\t([^\t]+)\t([^\t]+)/;

// ---------- 日期开头的制表符行（按列位置取值，不依赖任何单词） ----------

/**
 * 以日期开头的制表符行。这几种表格的差别只在列的结构：
 * - 钱包明细：`日期\t物品\t单价 ISK\t数量\t总额 ISK\t…`
 * - 采矿记录：`日期\t矿石\t数量\t体积\t价值 ISK\t星系`
 * - 月矿记录（两种）：`日期\t公司\t矿工\t矿石\t数量\t体积\t价值\t…`
 * - 战利品记录：`日期时间\t角色\t物品\t数量\t分组`（见 LOOT_TAB）
 *
 * 移植自 go-evepraisal（MIT License, Copyright (c) 2017 Kevin McDonald）的 wallet / mining_ledger /
 * moon_ledger 解析器，列位置相同，但这里按结构判断，不写死货币之外的单词。
 */
export const DATED_ROW = /^\d{4}[./-]\d{2}[./-]\d{2}(?: \d{2}:\d{2}(?::\d{2})?)?\t/;
const ISK_AMOUNT = /^-?[\d.,'’\s]+\s*(?:ISK|AUR)$/i;
const STARTS_WITH_DIGIT = /^-?\d/;
const HAS_LETTER = /\p{L}/u;

const parseDatedRow = (line: string): FormatLine | undefined => {
  if (!DATED_ROW.test(line)) {
    return undefined;
  }
  const columns = line.split('\t').map((column) => column.trim());
  const item = (name: string, quantityText: string | undefined): FormatLine | undefined => {
    const quantity = quantityText === undefined ? undefined : parseQuantity(quantityText);
    return quantity === undefined || !name ? undefined : { raw: line, name, quantity };
  };
  const [, name1 = '', column2 = '', column3 = '', column4 = '', column5 = '', column6 = ''] =
    columns;
  // 钱包：第 3 列是 ISK 金额，第 4 列是数量
  if (columns.length >= 5 && ISK_AMOUNT.test(column2) && STARTS_WITH_DIGIT.test(column3)) {
    return item(name1, column3);
  }
  // 采矿记录：第 2 列数量，第 3 列体积，第 4 列 ISK
  if (
    columns.length >= 5 &&
    HAS_LETTER.test(name1) &&
    STARTS_WITH_DIGIT.test(column2) &&
    STARTS_WITH_DIGIT.test(column3) &&
    ISK_AMOUNT.test(column4)
  ) {
    return item(name1, column2);
  }
  // 月矿记录：第 4 列矿石，第 5 列数量，第 6、7 列是体积和价值（可能只有数字）
  if (
    columns.length >= 7 &&
    HAS_LETTER.test(column3) &&
    STARTS_WITH_DIGIT.test(column4) &&
    STARTS_WITH_DIGIT.test(column5) &&
    STARTS_WITH_DIGIT.test(column6)
  ) {
    return item(column3, column4);
  }
  return undefined;
};

export function parseLootLine(line: string): FormatLine | undefined {
  const dated = parseDatedRow(line);
  if (dated) {
    return dated;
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

/** 表头：没有数字、至少 4 列，下一行是日期开头的制表符数据行时才算（其余制表符行不受影响） */
export const isLootHeader = (line: string, next: string | undefined): boolean =>
  line.split('\t').length >= 4 && !/\d/.test(line) && next !== undefined && DATED_ROW.test(next);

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
