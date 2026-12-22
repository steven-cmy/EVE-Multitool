import i18n from '@/core/i18n';

/**
 * EFT 文本解析与导出（只做文本，不查名称）。
 *
 * 格式来源：CCP 开发者站的 Fitting 指南 + pyfa 的扩展（植入体段、增效剂段、突变块）。
 *
 * **段落可能缺失**（例如没有无人机段），所以解析时只保留"文件里的块和空行数量"，
 * 物品真实属于哪个槽位由视图按物品本身的 dogma 效果判断（见 slots.ts）。
 * 这样 formatEft(parseEft(text)) 能原样还原文件（含突变块与空行）。
 */

export interface EftItem {
  name: string;
  charge?: string;
  /** 突变块编号（装备行末尾的 [n]） */
  mutationIndex?: number;
  /** `/offline` 后缀 */
  offline?: boolean;
}

export interface EftMutation {
  index: number;
  baseName: string;
  mutaplasmidName: string;
  /** 属性名 → 绝对值（`raw` 保留原文，例如 16185.0 不能丢成 16185） */
  attributes: { name: string; value: number; raw?: string }[];
}

export interface EftFit {
  shipName: string;
  fitName: string;
  /** 物品块，按文件顺序；块之间用 `gaps[i]` 个空行分隔 */
  blocks: EftItem[][];
  gaps: number[];
  /** 最后一个物品块到突变块之间的空行数 */
  mutationGap: number;
  mutations: EftMutation[];
}

const HEADER = /^\[([^,\]]+),\s*(.*)\]$/;

const parseItemLine = (line: string): EftItem | undefined => {
  let text = line.trim();
  if (!text) {
    return undefined;
  }

  let offline = false;
  if (/\/offline$/i.test(text)) {
    offline = true;
    text = text.replace(/\s*\/offline$/i, '');
  }

  const mutationMatch = /\[(\d+)\]$/.exec(text);
  const mutationIndex = mutationMatch ? Number(mutationMatch[1]) : undefined;
  if (mutationMatch) {
    text = text.slice(0, mutationMatch.index).trim();
  }
  // PyFa 的写法是「装备, 弹药 /OFFLINE [1]」：离线标记在突变编号前面
  if (/\/offline$/i.test(text)) {
    offline = true;
    text = text.replace(/\s*\/offline$/i, '');
  }

  let name = text;
  let charge: string | undefined;
  // 无人机/货柜的 `x数量` 在视图里处理，这里保留原文
  const comma = text.lastIndexOf(',');
  if (comma > 0) {
    name = text.slice(0, comma).trim();
    charge = text.slice(comma + 1).trim() || undefined;
  }

  return { name, charge, mutationIndex, offline: offline || undefined };
};

export const parseMutationBlocks = (block: string[]): EftMutation[] => {
  const mutations: EftMutation[] = [];
  for (let i = 0; i < block.length; i += 3) {
    const head = /^\[(\d+)\]\s*(.*)$/.exec(block[i]?.trim() ?? '');
    if (!head) {
      break;
    }
    const attributesLine = block[i + 2]?.trim() ?? '';
    mutations.push({
      index: Number(head[1]),
      baseName: head[2]!.trim(),
      mutaplasmidName: block[i + 1]?.trim() ?? '',
      attributes: attributesLine
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .map((part) => {
          const [name, value] = part.split(/\s+/);
          return { name: name ?? '', value: Number(value), raw: value };
        })
        .filter((entry) => entry.name && Number.isFinite(entry.value)),
    });
  }
  return mutations;
};

export function parseEft(text: string): EftFit {
  const lines = text.trimStart().replace(/\r\n/g, '\n').split('\n');
  const headerMatch = HEADER.exec(lines[0]?.trim() ?? '');
  if (!headerMatch) {
    throw new Error(i18n.global.t('fitting.errors.eftHeader'));
  }

  const fit: EftFit = {
    shipName: headerMatch[1]!.trim(),
    fitName: (headerMatch[2] ?? '').trim(),
    blocks: [],
    gaps: [],
    mutationGap: 0,
    mutations: [],
  };

  let current: string[] = [];
  let blanks = 0;
  let mutationLines: string[] = [];
  let mutationMode = false;

  const flush = () => {
    if (current.length > 0) {
      fit.blocks.push(
        current
          .map((line) => parseItemLine(line))
          .filter((item): item is EftItem => Boolean(item)),
      );
      fit.gaps.push(blanks);
      current = [];
      blanks = 0;
    }
  };

  for (const line of lines.slice(1)) {
    if (mutationMode) {
      if (line.trim() !== '') {
        mutationLines.push(line);
      }
      continue;
    }

    if (line.trim() === '') {
      if (current.length > 0) {
        flush();
      }
      blanks++;
      continue;
    }

    // 突变块从文件末尾的 `[n] 原始装备名` 开始
    if (current.length === 0 && /^\[\d+\]/.test(line.trim())) {
      mutationMode = true;
      fit.mutationGap = blanks;
      mutationLines = [line];
      blanks = 0;
      continue;
    }

    current.push(line);
  }
  flush();

  fit.mutations = parseMutationBlocks(mutationLines);

  // 第一块紧接着 header（header 与第一块之间固定 1 个空行，不计入 gaps）
  if (fit.gaps.length > 0) {
    fit.gaps.shift();
  }

  return fit;
}

const itemLine = (item: EftItem): string => {
  const charge = item.charge ? `, ${item.charge}` : '';
  const mutation = item.mutationIndex ? ` [${item.mutationIndex}]` : '';
  const offline = item.offline ? ' /offline' : '';
  return `${item.name}${charge}${mutation}${offline}`;
};

export function formatEft(fit: EftFit): string {
  const lines: string[] = [`[${fit.shipName}, ${fit.fitName}]`, ''];

  fit.blocks.forEach((block, index) => {
    lines.push(...block.map(itemLine));
    if (index < fit.blocks.length - 1) {
      const gap = fit.gaps[index] ?? 1;
      lines.push(...Array.from({ length: gap }, () => ''));
    }
  });

  if (fit.mutations.length > 0) {
    lines.push(...Array.from({ length: fit.mutationGap || 1 }, () => ''));
    for (const mutation of fit.mutations) {
      lines.push(
        `[${mutation.index}] ${mutation.baseName}`,
        `  ${mutation.mutaplasmidName}`,
        `  ${mutation.attributes.map((entry) => `${entry.name} ${entry.raw ?? entry.value}`).join(', ')}`,
      );
    }
  }

  return `${lines.join('\n')}\n`;
}

/** 按名称分组数量（无人机/货柜）：`Name xN` */
export const mergeItemCounts = (items: EftItem[]): { item: EftItem; count: number }[] => {
  const grouped = new Map<string, { item: EftItem; count: number }>();
  for (const item of items) {
    const match = /\s+x(\d+)$/i.exec(item.name);
    const name = match ? item.name.replace(/\s+x\d+$/i, '').trim() : item.name;
    const count = match ? Number(match[1]) : 1;
    const existing = grouped.get(name);
    if (existing) {
      existing.count += count;
    } else {
      grouped.set(name, { item: { ...item, name }, count });
    }
  }
  return [...grouped.values()];
};
