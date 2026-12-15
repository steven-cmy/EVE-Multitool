/**
 * 粘贴估价的文本解析（只解析，不做名称匹配；匹配见 resolve.ts）。
 *
 * 整段文本里的 EFT 结构行先处理：
 * - `[舰船, 配装名]` → 舰船 ×1
 * - `[Empty High slot]` 之类的空槽行 → 跳过
 * - 末尾的突变块（`[1] 装备名` 加缩进行）→ 跳过（装备本体在配装段里已经列出）
 * - 行尾的 `/offline` 与 `[n]` → 去掉
 *
 * 其余逐行尝试，第一个命中的规则生效：
 * 1. 制表符分隔（物品栏、货柜扫描、合同物品）：`名称\t数量\t…` 或 `数量\t名称`；定向扫描取类型列
 * 2. `数量 x 名称`
 * 3. `名称 x 数量`
 * 4. `装备,弹药`（EFT 装备行，逗号后空格可有可无；没写数量时弹药按装满算，写了 x数量 以数量为准）
 * 5. `数量 名称`
 * 6. `名称 数量`（最后一段是数字）
 * 7. 只有名称 → 数量 1
 *
 * 物品名本身可能带数字或逗号（`Cap Booster 800`），拆分有歧义的行会带上 `whole`，
 * 匹配时整行优先。
 */

import {
  DATED_ROW,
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

const DISTANCE = /^(-|[\d.,\s]+\s*(m|km|au|米|公里))$/i;

const ISK_VALUE = /^[\d.,'’\s]+(ISK|星币)$/i;

const INTEGER = /^-?\d+$/;

/**
 * 工业界面的蓝图页：`[N x ]名称\tME\tTE\t[-1]\t剩余流程\t…`。ME、TE 不是数量；
 * 数量是名称前的 `N x`（没有就是 1），剩余流程大于 0 的是蓝图副本。
 * 移植自 go-evepraisal industry 解析器（MIT License, Copyright (c) 2017 Kevin McDonald）。
 */
const parseIndustryBlueprint = (line: string, columns: string[]): ParsedLine | undefined => {
  if (
    !INTEGER.test(columns[1] ?? '') ||
    !INTEGER.test(columns[2] ?? '') ||
    !INTEGER.test(columns[3] ?? '')
  ) {
    return undefined;
  }
  const head = /^(?:(\d+)\s*[xX×]\s+)?(.+)$/.exec(columns[0]!);
  if (!head) {
    return undefined;
  }
  const runs = Number(INTEGER.test(columns[4] ?? '') ? columns[4] : columns[3]);
  const count = head[1] === undefined ? 1 : Number(head[1]);
  return {
    raw: line,
    name: head[2]!.trim(),
    quantity: count > 0 ? count : 1,
    ...(runs > 0 && { bpc: true, bpcRuns: runs }),
  };
};

const QUANTITY_COLUMN = /^[\d.,'’\s]+$/;

const parseTabbed = (line: string): ParsedLine | undefined => {
  if (!line.includes('\t')) {
    return undefined;
  }
  const columns = line.split('\t').map((column) => column.trim());
  const [first, second = '', third] = columns;
  if (!first) {
    return undefined;
  }

  const blueprint = parseIndustryBlueprint(line, columns);
  if (blueprint) {
    return blueprint;
  }
  // 定向扫描只有三列时：`标记或分组\t类型\t距离`
  if (columns.length === 3 && /\p{L}/u.test(second) && DISTANCE.test(columns[2]!)) {
    return { raw: line, name: second, quantity: 1 };
  }
  if (
    /^\d+$/.test(first) &&
    third &&
    columns.length >= 4 &&
    DISTANCE.test(columns[columns.length - 1]!)
  ) {
    return { raw: line, name: third, quantity: 1 };
  }
  if (parseQuantity(first) !== undefined && /\p{L}/u.test(second)) {
    return entry(line, second, first);
  }
  // 查看容器内容：`名称\t分组\t[位置]\t数量`，最后一列是数量
  const last = columns[columns.length - 1]!;
  if (
    columns.length >= 3 &&
    /\p{L}/u.test(second) &&
    parseQuantity(second) === undefined &&
    QUANTITY_COLUMN.test(last) &&
    parseQuantity(last) !== undefined
  ) {
    return entry(line, first, last);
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
  const match = /^(.+?)\s+[xX×]\s*(-?[\d.,'’\s\u3000]+)(?:\s*\([^()]*\))?$/.exec(line);
  return match ? splitCharge(entry(line, match[1]!.trim(), match[2]!)) : undefined;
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
  const match = /^(-?(?:\d{1,3}(?:[,.'’\s]\d{3})+|\d+))\s+(.*\p{L}.*)$/u.exec(line);
  return match ? { ...entry(line, match[2]!.trim(), match[1]!), whole: line } : undefined;
};

const parseNameThenTrailingNumber = (line: string): ParsedLine | undefined => {
  // 千分位只认逗号、点和不换行空格：普通空格会把 `Cap Booster 800 100` 粘成一个数
  const match = /^(.+?)\s+(-?(?:\d{1,3}(?:[,.'’\u00a0\u202f]\d{3})+|\d+))$/.exec(line);
  return match ? { ...entry(line, match[1]!.trim(), match[2]!), whole: line } : undefined;
};

/** `Tritanium (4662 Units)`：括号里是数量加一个单位词（单位词是什么语言无所谓） */
const parseUnitsInBrackets = (line: string): ParsedLine | undefined => {
  const match = /^(.+?)\s*\((\d[\d.,'’\s]*?)\s*\p{L}+\)$/u.exec(line);
  return match ? entry(line, match[1]!.trim(), match[2]!) : undefined;
};

/** 名字后面的杂项：德语、俄语客户端的星号，冒号，蓝图的 (Original) / (Copy) 标记（目前只认英文） */
const tidyName = (parsed: ParsedLine): ParsedLine => {
  if (!parsed.name) {
    return parsed;
  }
  let name = parsed.name.replace(/\s*\*+$/, '').replace(/\s*[:：]$/, '');
  let bpc = parsed.bpc;
  const marker = /\s*\((Original|Copy)\)$/i.exec(name);
  if (marker) {
    name = name.slice(0, marker.index);
    bpc = bpc || marker[1]!.toLowerCase() === 'copy';
  }
  return name === parsed.name ? parsed : { ...parsed, name, ...(bpc && { bpc }) };
};

const parseLine = (line: string): ParsedLine => tidyName(parseLineRaw(line));

const parseLineRaw = (line: string): ParsedLine =>
  parseTabbed(line) ??
  parseUnitsInBrackets(line) ??
  parseQuantityThenName(line) ??
  parseNameThenQuantity(line) ??
  parseModuleWithCharge(line) ??
  parseLeadingNumber(line) ??
  parseNameThenTrailingNumber(line) ?? { raw: line, name: line, quantity: 1 };

const SURVEY_ROW = /^[^\t]+\t[\d.,'’\s]+\t[\d.,'’\s]+\s*(?:m|km|au)$/i;
const FIT_HEADER = /^\[([^,[\]]+),.*\]$/;
const EMPTY_SLOT = /^\[[^,[\]]*(empty|slot|空|槽)[^,[\]]*\]$/i;
const MUTATION_HEAD = /^\[\d+\]\s+\S/;

export function parseLines(text: string): { lines: ParsedLine[] } {
  const killmail = parseKillmail(text);
  if (killmail) {
    return { lines: killmail };
  }

  const lines: ParsedLine[] = [];
  let inMutation = false;
  const rawLines = text.split(/\r?\n/);
  // 测量扫描：`矿石\t数量\t距离`，没有数量的单独矿石名行是扫描到但没读出数量的，跳过
  const surveyScan = rawLines.some((raw) => SURVEY_ROW.test(raw.trim()));

  for (const [index, rawLine] of rawLines.entries()) {
    let line = rawLine.trim();
    if (!line) {
      continue;
    }
    if (isLootHeader(line, rawLines[index + 1]?.trim())) {
      continue;
    }
    if (surveyScan && !line.includes('\t') && !/\d/.test(line)) {
      continue;
    }
    // 工业窗口的分组行（`Components\t\t\t\t`）和没有数字的 4 列以上表头是标题，不是物品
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
      lines.push(loot);
      continue;
    }
    // 日期开头但认不出是钱包 / 采矿 / 月矿 / 战利品的行（例如托管、订单变动）不是物品
    if (DATED_ROW.test(line)) {
      continue;
    }
    const header = FIT_HEADER.exec(line);
    if (header) {
      lines.push({ raw: line, name: header[1]!.trim(), quantity: 1 });
      continue;
    }
    line = line.replace(/\s*\/offline$/i, '').replace(/\s*\[\d+\]$/, '');
    lines.push(parseLine(line));
  }

  return { lines };
}
