/**
 * 粘贴估价的文本解析（只解析，不做名称匹配）。
 *
 * 支持的格式（逐行尝试，第一个命中的规则生效）：
 * 1. 制表符分隔（库存列表复制）：`名称\t数量\t…`，数量列可以是空
 * 2. `数量 x 名称`
 * 3. `名称 x 数量`
 * 4. `名称 数量`（最后一段是数字）
 * 5. 只有名称 → 数量 1
 */

export type ParseError = 'quantity';

export interface ParsedLine {
  raw: string;
  name?: string;
  quantity?: number;
  error?: ParseError;
}

/** 数量解析：去掉千位分隔符（`,` / `.`）与空白，再取正整数 */
export function parseQuantity(raw: string): number | undefined {
  const cleaned = raw
    .replace(/[,\s\u3000]/g, '')
    .replace(/\./g, '')
    .trim();
  if (!/^\d+$/.test(cleaned)) {
    return undefined;
  }
  const value = Number.parseInt(cleaned, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

const parseTabbed = (line: string): ParsedLine | undefined => {
  if (!line.includes('\t')) {
    return undefined;
  }
  const columns = line.split('\t');
  const name = columns[0]?.trim();
  if (!name) {
    return undefined;
  }
  const quantityColumn = (columns[1] ?? '').trim();
  if (quantityColumn === '') {
    return { raw: line, name, quantity: 1 };
  }
  const quantity = parseQuantity(quantityColumn);
  return quantity === undefined
    ? { raw: line, name, error: 'quantity' }
    : { raw: line, name, quantity };
};

const parseQuantityThenName = (line: string): ParsedLine | undefined => {
  const match = /^(-?[\d.,\s\u3000]+?)\s*[xX]\s*(.+)$/.exec(line);
  if (!match) {
    return undefined;
  }
  const quantity = parseQuantity(match[1]!);
  const name = match[2]!.trim();
  if (!name) {
    return undefined;
  }
  return quantity === undefined
    ? { raw: line, name, error: 'quantity' }
    : { raw: line, name, quantity };
};

const parseNameThenQuantity = (line: string): ParsedLine | undefined => {
  const match = /^(.+?)\s*[xX]\s*(-?[\d.,\s\u3000]+)$/.exec(line);
  if (!match) {
    return undefined;
  }
  const name = match[1]!.trim();
  const quantity = parseQuantity(match[2]!);
  if (!name) {
    return undefined;
  }
  return quantity === undefined
    ? { raw: line, name, error: 'quantity' }
    : { raw: line, name, quantity };
};

const parseNameThenTrailingNumber = (line: string): ParsedLine | undefined => {
  const match = /^(.+?)\s+(-?[\d.,\s\u3000]+)$/.exec(line);
  if (!match) {
    return undefined;
  }
  const name = match[1]!.trim();
  const quantity = parseQuantity(match[2]!);
  if (!name) {
    return undefined;
  }
  return quantity === undefined
    ? { raw: line, name, error: 'quantity' }
    : { raw: line, name, quantity };
};

const parseLine = (line: string): ParsedLine => {
  const tabbed = parseTabbed(line);
  if (tabbed) {
    return tabbed;
  }

  const quantityThenName = parseQuantityThenName(line);
  if (quantityThenName) {
    return quantityThenName;
  }

  const nameThenQuantity = parseNameThenQuantity(line);
  if (nameThenQuantity) {
    return nameThenQuantity;
  }

  const trailingNumber = parseNameThenTrailingNumber(line);
  if (trailingNumber) {
    return trailingNumber;
  }

  return { raw: line, name: line.trim(), quantity: 1 };
};

export function parseLines(text: string): { lines: ParsedLine[] } {
  const lines: ParsedLine[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    lines.push(parseLine(line));
  }

  return { lines };
}
