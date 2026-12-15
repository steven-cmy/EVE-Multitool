/**
 * 粘贴估价的文本解析（只解析，不做名称匹配；匹配见 resolve.ts）。
 *
 * 部分格式与容错规则移植自 go-evepraisal（https://github.com/steven-cmy/go-evepraisal，
 * MIT License, Copyright (c) 2017 Kevin McDonald）：数量小数、采矿/月矿账本、钱包明细、
 * 工业窗口材料/蓝图页、货柜扫描版本后缀、列表里的冒号与单引号千分位等。
 *
 * 整段文本里的 EFT 结构行先处理：
 * - `[舰船, 配装名]` → 舰船 ×1
 * - `[Empty High slot]` 之类的空槽行 → 跳过
 * - 末尾的突变块（`[1] 装备名` 加缩进行）→ 跳过（装备本体在配装段里已经列出）
 * - 行尾的 `/offline` 与 `[n]` → 去掉
 *
 * 其余逐行尝试，第一个命中的规则生效：
 * 1. 制表符分隔（物品栏、货柜扫描、合同物品、工业窗口、PI）：结构规则见 formats.ts / parseTabbed
 * 2. `数量 x 名称`（含 `9'584'701 x Tritanium`）
 * 3. `名称 x 数量`，允许末尾 `(Item Exchange)` 之类的括号说明
 * 4. `装备,弹药`（EFT 装备行，逗号后空格可有可无；没写数量时弹药按装满算，写了 x数量 以数量为准）
 * 5. `名称 (N Units)`（工业窗口材料）
 * 6. `数量 名称`
 * 7. `名称 数量`（最后一段是数字，也支持单引号千分位）
 * 8. 只有名称 → 数量 1
 *
 * 物品名本身可能带数字或逗号（`Cap Booster 800`），拆分有歧义的行会带上 `whole`，
 * 匹配时整行优先。
 */

import {
  isLootHeader,
  parseContractDetails,
  parseKillmail,
  parseLootLine,
  parseQuantity,
  type KillmailSection,
} from './formats';

export { parseQuantity };

export type ParseError = 'quantity';

export interface ParsedLine {
  raw: string;
  name?: string;
  quantity?: number;
  /** 装备行里装填的弹药，数量同 `quantity` */
  charge?: string;
  /** 行里没写数量：弹药按装满算（容量 ÷ 体积）；写了数量（` x3`）则以数量为准 */
  fillCharge?: boolean;
  /** 整行本身可能就是物品名；匹配时优先，命中则数量为 1 */
  whole?: string;
  error?: ParseError;
  /** 击杀报告里的段（掉落 / 摧毁） */
  section?: KillmailSection;
  /** 合同里的蓝图副本；市场上卖的是原版，不能拿原版价格估副本 */
  bpc?: boolean;
  bpcRuns?: number;
  /** 合同里写的材料等级 */
  bpcMe?: number;
  /** 明确是原版蓝图：合同详情列写明（或只有 ME / TE），或资产列表里带估价 */
  bpo?: boolean;
}

const entry = (raw: string, name: string, quantityText: string): ParsedLine => {
  const quantity = parseQuantity(quantityText);
  return quantity === undefined ? { raw, name, error: 'quantity' } : { raw, name, quantity };
};

const DISTANCE = /^(-|[\d.,'’\s\u00a0]+\s*(m|km|au|米|公里))$/i;

const ISK_VALUE = /^[\d.,'’\s]+(ISK|星币)$/i;

const NUMERIC_CELL = /^-?[\d.,'’\u00a0\u202f]*\d[\d.,'’\u00a0\u202f]*$/;

const parseTabbed = (line: string): ParsedLine | undefined => {
  if (!line.includes('\t')) {
    return undefined;
  }
  const columns = line.split('\t').map((column) => column.trim());
  const [first, second = '', third] = columns;
  if (!first) {
    // PI 新格式：开头制表符，名称在第 2 列、数量在第 3 列（可能还带体积列）
    if (
      columns.length >= 3 &&
      second &&
      /\p{L}/u.test(second) &&
      parseQuantity(third ?? '') !== undefined
    ) {
      return entry(line, second, third!);
    }
    return undefined;
  }

  if (
    /^\d+$/.test(first) &&
    third &&
    columns.length >= 4 &&
    DISTANCE.test(columns[columns.length - 1]!)
  ) {
    return { raw: line, name: third, quantity: 1 };
  }

  // 定向扫描（+ / 玩家/船名/距离）与勘测扫描（矿名/数量/距离）
  if (columns.length >= 3 && third && DISTANCE.test(columns[columns.length - 1]!)) {
    if (parseQuantity(second) !== undefined && second) {
      return entry(line, first, second);
    }
    if (second) {
      return { raw: line, name: second, quantity: 1 };
    }
  }

  // 工业窗口蓝图页：名称（可带 `N x ` 前缀）、ME、TE、[????]、剩余流程数、位置、分组
  if (
    columns.length >= 4 &&
    NUMERIC_CELL.test(second) &&
    NUMERIC_CELL.test(third ?? '') &&
    (/\bBlueprint\b/i.test(first) || /^\d+\s*[xX×]\s+/.test(first))
  ) {
    const prefix = /^(\d+)\s*[xX×]\s+(.+)$/.exec(first);
    const name = prefix ? prefix[2]!.trim() : first;
    const quantity = prefix ? (parseQuantity(prefix[1]!) ?? 1) : 1;
    const fourth = columns[4];
    const runsText = fourth !== undefined && NUMERIC_CELL.test(fourth) ? fourth : columns[3];
    const runs = runsText ? (parseQuantity(runsText) ?? 0) : 0;
    return {
      raw: line,
      name,
      quantity,
      ...(runs > 0 && { bpc: true, bpcRuns: runs }),
    };
  }

  if (parseQuantity(first) !== undefined && /\p{L}/u.test(second)) {
    return entry(line, second, first);
  }
  // 资产列表：蓝图副本没有估价，带估价的蓝图是原版（对非蓝图物品这个标记不起作用）
  const original = columns.slice(2).some((column) => ISK_VALUE.test(column)) && { bpo: true };
  // 合同物品：名称 / 数量 / 类型 / 分类 / 详情，BPC 的流程数在详情列
  if (columns.length >= 5 && parseQuantity(second) !== undefined) {
    const { bpc, bpo, bpcRuns, bpcMe } = parseContractDetails(columns[4]!);
    if (bpc) {
      return { ...entry(line, first, second), bpc, bpcRuns, bpcMe };
    }
    return { ...entry(line, first, second), ...(bpo && { bpo }), ...original };
  }
  // 查看容器内容 / 货柜扫描：名称、分类、位置（可空）、最后一列是数量。
  // 仅当第 2 列不是数量时生效；物品栏第 2 列是数量，行尾的元等级 / 科技等级列不能覆盖它。
  if (
    parseQuantity(second) === undefined &&
    columns.length >= 3 &&
    parseQuantity(columns[columns.length - 1]!) !== undefined &&
    columns.slice(1, -1).some((column) => /\p{L}/u.test(column))
  ) {
    return entry(line, first, columns[columns.length - 1]!);
  }
  // 数量列为空（单个已组装物品）或根本不是数字（没显示数量列）时按 1
  if (!/\d/.test(second) || /\p{L}/u.test(second)) {
    return { raw: line, name: first, quantity: 1, ...original };
  }
  return { ...entry(line, first, second), ...original };
};

/** 逗号后可以没有空格：EFT 导出是 `装备,弹药` */
const MODULE_CHARGE = /^(.*\p{L}.*?),\s*(\D.*)$/u;

/** `装备,弹药 x3` / `3 x 装备,弹药`：数量对装备和弹药都生效 */
const splitCharge = (parsed: ParsedLine): ParsedLine => {
  const split = parsed.error ? undefined : MODULE_CHARGE.exec(parsed.name ?? '');
  return split ? { ...parsed, name: split[1]!.trim(), charge: split[2]!.trim() } : parsed;
};

const parseQuantityThenName = (line: string): ParsedLine | undefined => {
  const match = /^(-?[\d.,'’\s\u3000]+?)\s*[xX×]\s+(.+)$/.exec(line);
  return match ? splitCharge(entry(line, match[2]!.trim(), match[1]!)) : undefined;
};

const parseNameThenQuantity = (line: string): ParsedLine | undefined => {
  // 合同物品交换：`Zircon x 21163 (Item Exchange)`，括号说明在数量后面
  const withoutNote = line.replace(/\s*\([^()]*\)\s*$/, '');
  const match = /^(.+?)\s+[xX×]\s*(-?[\d.,'’\s\u3000]+)$/.exec(withoutNote);
  return match ? splitCharge(entry(line, match[1]!.trim(), match[2]!)) : undefined;
};

/** 工业窗口材料：`Tritanium (4662 Units)` */
const parseIndustrialUnits = (line: string): ParsedLine | undefined => {
  const match = /^(.+?)\s*\(\s*(\d[\d.,'’\s\u00a0\u202f]*)\s+\p{L}[^()]*\)$/u.exec(line);
  return match ? entry(line, match[1]!.trim(), match[2]!) : undefined;
};

const parseModuleWithCharge = (line: string): ParsedLine | undefined => {
  const match = MODULE_CHARGE.exec(line);
  if (!match) {
    return undefined;
  }
  return {
    raw: line,
    name: match[1]!.trim(),
    charge: match[2]!.trim(),
    fillCharge: true,
    quantity: 1,
    whole: line,
  };
};

const parseLeadingNumber = (line: string): ParsedLine | undefined => {
  const match = /^(-?(?:\d{1,3}(?:[,.'’\s\u00a0\u202f]\d{3})+|\d+))\s+(.*\p{L}.*)$/u.exec(line);
  return match ? { ...entry(line, match[2]!.trim(), match[1]!), whole: line } : undefined;
};

const parseNameWithColonQuantity = (line: string): ParsedLine | undefined => {
  const match = /^(.+?):\s*(-?[\d.,'’\s\u00a0\u202f]+)$/.exec(line);
  return match ? { ...entry(line, match[1]!.trim(), match[2]!), whole: line } : undefined;
};

const parseNameThenTrailingNumber = (line: string): ParsedLine | undefined => {
  // 千分位只认逗号、点、单引号和不换行空格：普通空格会把 `Cap Booster 800 100` 粘成一个数
  const match = /^(.+?)\s+(-?(?:\d{1,3}(?:[,.'’\u00a0\u202f]\d{3})+|\d+))$/.exec(line);
  return match ? { ...entry(line, match[1]!.trim(), match[2]!), whole: line } : undefined;
};

const parseLine = (line: string): ParsedLine =>
  parseTabbed(line) ??
  parseQuantityThenName(line) ??
  parseNameThenQuantity(line) ??
  parseIndustrialUnits(line) ??
  parseModuleWithCharge(line) ??
  parseLeadingNumber(line) ??
  parseNameWithColonQuantity(line) ??
  parseNameThenTrailingNumber(line) ?? { raw: line, name: line, quantity: 1 };

const COPY_SUFFIX = /^(.*?)\s+\(Copy\)$/i;
const ORIGINAL_SUFFIX = /^(.*?)\s+\(Original\)$/i;

/** 名称清洗：货柜扫描的 (Copy)/(Original) 后缀、末尾的 `*` 和 `:` */
const fixParsed = (parsed: ParsedLine): ParsedLine => {
  const originalName = parsed.name;
  if (!originalName) {
    return parsed;
  }
  const next: ParsedLine = { ...parsed };
  let name = originalName;
  const copy = COPY_SUFFIX.exec(name);
  if (copy) {
    name = copy[1]!;
    next.bpc = true;
  } else {
    const original = ORIGINAL_SUFFIX.exec(name);
    if (original) {
      name = original[1]!;
      next.bpo = true;
    }
  }
  next.name = name
    .replace(/\s*\*+\s*$/, '')
    .replace(/\s*:\s*$/, '')
    .trim();
  return next;
};

const FIT_HEADER = /^\[([^,[\]]+),.*\]$/;
const EMPTY_SLOT = /^\[[^,[\]]*(empty|slot|空|槽)[^,[\]]*\]$/i;
const MUTATION_HEAD = /^\[\d+\]\s+\S/;

const IGNORED_HEADERS = [
  /^(?:Components|Minerals|Planetary materials|Items|Datacores|Optional items|No item selected)\t*\s*$/,
  /^Item\tRequired\tAvailable\tEst\. Unit price\ttypeID$/,
  /^Timestamp\tCorporation\tPilot\tOre Type\tQuantity\tVolume\tEst\. Price\tOre TypeID\tSolarSystemID$/,
  /^(?:High power|Medium power|Low power|Rig Slot|Sub System|Charges|Drones|Fuel)$/,
  /^\d{4}\.\d{2}\.\d{2} \d{2}:\d{2}:\d{2}\t[^\t]+\t-?[\d.,'’\s]+ (?:ISK|AUR)\t[\d.,'’\s]+ (?:ISK|AUR)\t/i,
];

const SURVEY_ROW = /^[^\t]+\t[\d.,'’]+\t[\d.,'’\s\u00a0]+\s*(?:m|km)$/i;
const DATED_ROW = /^\d{4}\.\d{2}\.\d{2}(?: \d{2}:\d{2}(?::\d{2})?)?\t/;

export function parseLines(text: string): { lines: ParsedLine[] } {
  const killmail = parseKillmail(text);
  if (killmail) {
    return { lines: killmail.map(fixParsed) };
  }

  const lines: ParsedLine[] = [];
  let inMutation = false;
  const rawLines = text.split(/\r?\n/);
  const isSurveyScan = rawLines.some((rawLine) => SURVEY_ROW.test(rawLine.trim()));

  for (const [index, rawLine] of rawLines.entries()) {
    let line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (IGNORED_HEADERS.some((pattern) => pattern.test(line))) {
      continue;
    }
    if (isLootHeader(line, rawLines[index + 1]?.trim())) {
      continue;
    }
    if (isSurveyScan && !line.includes('\t')) {
      // 勘测扫描里只有矿名、没有数量和距离的行不算物品
      continue;
    }
    // 工业窗口的分组行（Components 后跟多个空列）和没有数字的 4 列以上表头是标题，不是物品
    if (/^[^\t]+\t{3,}\s*$/.test(rawLine) || (line.split('\t').length >= 4 && !/\d/.test(line))) {
      continue;
    }
    if (MUTATION_HEAD.test(line)) {
      inMutation = true;
      continue;
    }
    if (inMutation && /^\s/.test(rawLine)) {
      continue;
    }
    inMutation = false;

    if (EMPTY_SLOT.test(line)) {
      continue;
    }
    const loot = parseLootLine(line);
    if (loot) {
      lines.push(fixParsed(loot));
      continue;
    }
    // 日期开头但认不出是钱包 / 采矿 / 月矿 / 战利品的行（例如托管、订单变动）不是物品
    if (DATED_ROW.test(line)) {
      continue;
    }
    const header = FIT_HEADER.exec(line);
    if (header) {
      lines.push(fixParsed({ raw: line, name: header[1]!.trim(), quantity: 1 }));
      continue;
    }
    line = line.replace(/\s*\/offline$/i, '').replace(/\s*\[\d+\]$/i, '');
    lines.push(fixParsed(parseLine(line)));
  }

  return { lines };
}
