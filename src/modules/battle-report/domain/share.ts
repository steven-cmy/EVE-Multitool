import { sideColor } from './colors';
import type { SideStats } from './stats';

/**
 * 分享图：把当前战报汇总画成一张 PNG（各方并排的列：势力、飞行员、舰船、ISK 和总伤害，带图标），复制到剪贴板。
 * 分两步：`buildShareModel` 把统计整理成要画的文字、数字和图标地址（纯函数，可测），
 * `renderShareCanvas` 先加载图标再用画布画出来；图标加载失败时只留空位，不影响出图。
 */

export interface SharePilotInput {
  name: string;
  shipName: string;
  shipIcon?: string;
  /** 这艘船之后丢了逃生舱：画在舰船图标右下角 */
  podIcon?: string;
  corpIcon?: string;
  allianceIcon?: string;
  /** 军团名 · 联盟名 */
  org: string;
  /** 船体口径时名字后面的科技等级角标：官方角标图（取不到就画文字） */
  badgeUrl?: string;
  badgeText?: string;
  lostValue: number;
  losses: number;
  damage: number;
}

export interface ShareGroupInput {
  icon?: string;
  /** 联盟或军团名 */
  name: string;
  /** 联盟下面出现的军团名；军团本身没有联盟时放"无联盟"之类的说明 */
  sub: string;
  pilots: number;
}

export interface ShareInputRow {
  id: string;
  label: string;
  stats: SideStats;
  /** 该拨造成的全部伤害 */
  damage: number;
  groups: ShareGroupInput[];
  pilots: SharePilotInput[];
}

export interface ShareInput {
  title: string;
  subtitle: string;
  /** 顶部几个大数字：标签与数值 */
  metrics: { label: string; value: string }[];
  labels: {
    pilots: string;
    shipsLost: string;
    iskKilled: string;
    kills: string;
    iskLost: string;
    efficiency: string;
    damage: string;
    lostValue: string;
    /** 没显示的势力里的人数合计 */
    morePeople: (count: number) => string;
    morePilots: (count: number) => string;
    /** 链接预览图里放不下的方 */
    moreSides: (count: number) => string;
  };
  rows: ShareInputRow[];
  /** 右下角署名，由调用方按当前语言写好 */
  footer: string;
  formatIsk: (value: number) => string;
  formatDamage: (value: number) => string;
}

export interface SharePilotLine {
  shipIcon?: string;
  podIcon?: string;
  corpIcon?: string;
  allianceIcon?: string;
  name: string;
  badgeUrl?: string;
  badgeText?: string;
  sub: string;
  /** 舰船名和军团联盟名（sub 是两者合并的一行） */
  ship: string;
  org: string;
  /** 这一行有过损失：整行淡红底，舰船名和损失价值用红字 */
  lossRow: boolean;
  lost: string;
  damage: string;
}

export interface ShareColumn {
  color: string;
  label: string;
  /** 头部大字：该拨的 ISK 损失 */
  headline: string;
  headlineLabel: string;
  stats: { label: string; value: string }[];
  /** 0–1；没有损失可比时为 null */
  efficiency: number | null;
  efficiencyText: string;
  groups: { icon?: string; text: string; sub: string }[];
  pilots: SharePilotLine[];
  heads: { lost: string; damage: string };
}

export interface ShareModel {
  title: string;
  subtitle: string;
  metrics: { label: string; value: string }[];
  columns: ShareColumn[];
  footer: string;
  /** 链接预览图用：被省略的飞行员行和方 */
  more: { pilots: (count: number) => string; sides: (count: number) => string };
}

const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

/** 每边最多显示的势力数；再加一行写「还有 N 人」，两边都占满这几行，高度才一致 */
const MAX_GROUPS = 3;

export function buildShareModel(input: ShareInput): ShareModel {
  const { labels } = input;
  // 两边势力行数取较大者对齐，不再固定留空行；有人被折起才多一行「还有 N 人」
  const shownCount = Math.min(
    MAX_GROUPS,
    Math.max(0, ...input.rows.map((row) => row.groups.length)),
  );
  const anyHidden = input.rows.some((row) => row.groups.length > MAX_GROUPS);
  const columns: ShareColumn[] = input.rows.map((row) => {
    const { stats } = row;
    const ranked = [...row.groups].sort((a, b) => b.pilots - a.pilots);
    const shown = ranked.slice(0, MAX_GROUPS);
    const hiddenPeople = ranked.slice(MAX_GROUPS).reduce((sum, group) => sum + group.pilots, 0);
    const groups: { icon?: string; text: string; sub: string }[] = shown.map((group) => ({
      icon: group.icon,
      text: `(${group.pilots}) ${group.name}`,
      sub: group.sub,
    }));
    // 不够的用空行占位，最后一行留给「还有 N 人」
    while (groups.length < shownCount) groups.push({ icon: undefined, text: '', sub: '' });
    if (anyHidden) {
      groups.push({
        icon: undefined,
        text: hiddenPeople > 0 ? labels.morePeople(hiddenPeople) : '',
        sub: '',
      });
    }
    // 损失价值大的排前面，同价值按伤害
    const ordered = [...row.pilots].sort(
      (a, b) => b.lostValue - a.lostValue || b.damage - a.damage,
    );
    const pilots = ordered.map((pilot) => ({
      shipIcon: pilot.shipIcon,
      podIcon: pilot.podIcon,
      corpIcon: pilot.corpIcon,
      allianceIcon: pilot.allianceIcon,
      name: pilot.name,
      badgeUrl: pilot.badgeUrl,
      badgeText: pilot.badgeText,
      sub: [pilot.shipName, pilot.org].filter(Boolean).join(' · '),
      ship: pilot.shipName,
      org: pilot.org,
      lossRow: pilot.losses > 0,
      lost: pilot.losses > 0 ? input.formatIsk(pilot.lostValue) : '',
      damage:
        pilot.damage > 0
          ? `${input.formatDamage(pilot.damage)} (${percent(row.damage > 0 ? pilot.damage / row.damage : 0)})`
          : '',
    }));
    return {
      color: sideColor(row.id),
      label: row.label,
      headline: input.formatIsk(stats.iskLost),
      headlineLabel: labels.iskLost,
      stats: [
        { label: labels.pilots, value: String(stats.pilots) },
        { label: labels.shipsLost, value: String(stats.shipsLost) },
        { label: labels.iskKilled, value: input.formatIsk(stats.iskKilled) },
        { label: labels.kills, value: String(stats.kills) },
        { label: labels.damage, value: input.formatDamage(row.damage) },
      ],
      efficiency: stats.efficiency,
      efficiencyText: `${labels.efficiency} ${percent(stats.efficiency)}`,
      groups,
      pilots,
      heads: { lost: labels.lostValue, damage: labels.damage },
    };
  });

  return {
    title: input.title,
    subtitle: input.subtitle,
    metrics: input.metrics,
    columns,
    footer: input.footer,
    more: { pilots: labels.morePilots, sides: labels.moreSides },
  };
}

/** 一边的宽度：为手机聊天里缩小着看设计。两边并排共 1000 逻辑像素，单边 520，三边及以上每列 480；字号偏大，行紧凑 */
const WIDTH_TWO = 1000;
const WIDTH_ONE = 520;
const COL_MANY = 480;
const COL_GAP = 8;
const PAD = 8;
const HEADER_HEIGHT = 88;
const COL_HEAD = 112;
const GROUP_ROW = 30;
const PILOT_HEAD = 24;
const PILOT_ROW = 46;
const FONT =
  '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

const BG = '#0a1118';
const PANEL = '#111d27';
const PANEL_ALT = '#0e1822';
const LOSS_ROW = 'rgba(232, 80, 80, 0.18)';
const LINE = '#25404f';
const TEXT = '#e4edf3';
const MUTED = '#8ea4b2';
const ACCENT = '#f0a830';
const DANGER = '#e8744a';
const LOSS_TEXT = '#ff6b6b';

/** 文字太宽时截断并加省略号 */
export function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

const columnHeight = (column: ShareColumn): number =>
  COL_HEAD +
  (column.groups.length ? 4 + column.groups.length * GROUP_ROW + 4 : 0) +
  PILOT_HEAD +
  column.pilots.length * PILOT_ROW +
  6;

export const shareWidth = (model: ShareModel): number => {
  const count = model.columns.length;
  if (count <= 1) return WIDTH_ONE;
  if (count === 2) return WIDTH_TWO;
  return PAD * 2 + count * COL_MANY + (count - 1) * COL_GAP;
};

const columnWidth = (model: ShareModel): number => {
  const count = Math.max(1, model.columns.length);
  return (shareWidth(model) - PAD * 2 - (count - 1) * COL_GAP) / count;
};

export function shareHeight(model: ShareModel): number {
  const tallest = Math.max(0, ...model.columns.map(columnHeight));
  return HEADER_HEIGHT + tallest + 8 + 26;
}

/** 加载一张图标；失败（网络、跨域）返回 undefined，调用方留空位 */
export const loadShareImage = (url: string | undefined): Promise<HTMLImageElement | undefined> =>
  new Promise((resolve) => {
    if (!url) return resolve(undefined);
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(undefined);
    image.src = url;
  });

/** 画出分享图；`scale` 是像素倍数（高分屏更清晰） */
export async function renderShareCanvas(model: ShareModel, scale = 2): Promise<HTMLCanvasElement> {
  const urls = new Set<string>();
  for (const column of model.columns) {
    for (const group of column.groups) if (group.icon) urls.add(group.icon);
    for (const pilot of column.pilots) {
      for (const url of [pilot.shipIcon, pilot.podIcon, pilot.corpIcon, pilot.allianceIcon, pilot.badgeUrl])
        if (url) urls.add(url);
    }
  }
  const loaded = new Map<string, HTMLImageElement | undefined>(
    await Promise.all([...urls].map(async (url) => [url, await loadShareImage(url)] as const)),
  );
  const icon = (
    ctx: CanvasRenderingContext2D,
    url: string | undefined,
    x: number,
    y: number,
    size: number,
  ) => {
    const image = url ? loaded.get(url) : undefined;
    if (image) {
      ctx.drawImage(image, x, y, size, size);
    } else if (url) {
      ctx.strokeStyle = LINE;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    }
  };

  const width = shareWidth(model);
  const height = shareHeight(model);
  const colWidth = columnWidth(model);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unsupported');
  ctx.scale(scale, scale);
  const inner = width - PAD * 2;

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'alphabetic';

  // 顶部：位置与时间，右边几个大数字
  ctx.fillStyle = PANEL;
  ctx.fillRect(PAD, 8, inner, HEADER_HEIGHT - 12);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(PAD, 8, 4, HEADER_HEIGHT - 12);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 34px ${FONT}`;
  const titleWidth = Math.min(inner * 0.44, 460);
  ctx.fillText(ellipsize(ctx, model.title, titleWidth), PAD + 14, 46);
  ctx.fillStyle = MUTED;
  ctx.font = `400 17px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.subtitle, titleWidth), PAD + 14, 72);
  const metricArea = inner - titleWidth - 36;
  const metricWidth = metricArea / Math.max(1, model.metrics.length);
  model.metrics.forEach((metric, index) => {
    const cx = PAD + 14 + titleWidth + 22 + metricWidth * (index + 0.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = index === 0 ? ACCENT : index === 1 ? DANGER : TEXT;
    ctx.font = `700 32px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.value, metricWidth - 6), cx, 46);
    ctx.fillStyle = MUTED;
    ctx.font = `400 16px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.label, metricWidth - 6), cx, 70);
  });

  const top = HEADER_HEIGHT;
  const colHeight = Math.max(0, ...model.columns.map(columnHeight));
  model.columns.forEach((column, index) => {
    const x = PAD + index * (colWidth + COL_GAP);
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, top, colWidth, colHeight);
    ctx.fillStyle = column.color;
    ctx.fillRect(x, top, colWidth, 4);

    // 第一行：拨名；右边是损失 ISK 大字
    ctx.textAlign = 'right';
    ctx.fillStyle = column.color;
    ctx.font = `700 32px ${FONT}`;
    ctx.fillText(column.headline, x + colWidth - 10, top + 36);
    const headWidth = ctx.measureText(column.headline).width;
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 26px ${FONT}`;
    ctx.fillText(ellipsize(ctx, column.label, colWidth - 20 - headWidth - 8), x + 10, top + 34);

    // 四项小统计排成一行：数值在上，名称在下
    const small = column.stats.slice(0, 4);
    const cell = (colWidth - 20) / Math.max(1, small.length);
    small.forEach((stat, i) => {
      const sx = x + 10 + i * cell;
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `600 21px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.value, cell - 6), sx, top + 60);
      ctx.fillStyle = MUTED;
      ctx.font = `400 14px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.label, cell - 6), sx, top + 76);
    });

    // 效率条
    const barY = top + 84;
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x + 10, barY, colWidth - 20, 20);
    if (column.efficiency !== null) {
      ctx.fillStyle = column.color;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x + 10, barY, (colWidth - 20) * Math.min(1, Math.max(0, column.efficiency)), 20);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = TEXT;
    ctx.font = `500 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(column.efficiencyText, x + colWidth / 2, barY + 16);

    let y = top + COL_HEAD;
    ctx.textAlign = 'left';
    if (column.groups.length) {
      y += 4;
      for (const group of column.groups) {
        if (!group.text) {
          y += GROUP_ROW;
          continue;
        }
        icon(ctx, group.icon, x + 10, y + 2, 26);
        ctx.fillStyle = TEXT;
        ctx.font = `500 19px ${FONT}`;
        const text = ellipsize(ctx, group.text, colWidth - 54);
        ctx.fillText(text, x + 42, y + 21);
        if (group.sub) {
          const used = ctx.measureText(text).width;
          ctx.fillStyle = MUTED;
          ctx.font = `400 15px ${FONT}`;
          ctx.fillText(
            ellipsize(ctx, `· ${group.sub}`, Math.max(0, colWidth - 54 - used - 6)),
            x + 42 + used + 6,
            y + 21,
          );
        }
        y += GROUP_ROW;
      }
      y += 4;
    }

    // 飞行员表头
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x, y, colWidth, PILOT_HEAD);
    ctx.fillStyle = MUTED;
    ctx.font = `600 14px ${FONT}`;
    const rightDmg = x + colWidth - 10;
    const rightLost = rightDmg - 76;
    ctx.textAlign = 'right';
    ctx.fillText(column.heads.lost, rightLost, y + 17);
    ctx.fillText(column.heads.damage, rightDmg, y + 17);
    y += PILOT_HEAD;

    column.pilots.forEach((pilot, row) => {
      if (pilot.lossRow) {
        ctx.fillStyle = LOSS_ROW;
        ctx.fillRect(x, y, colWidth, PILOT_ROW);
      } else if (row % 2 === 1) {
        ctx.fillStyle = PANEL_ALT;
        ctx.fillRect(x, y, colWidth, PILOT_ROW);
      }
      icon(ctx, pilot.shipIcon, x + 6, y + 5, 36);
      icon(ctx, pilot.podIcon, x + 26, y + 25, 18);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `600 20px ${FONT}`;
      const nameMax = rightLost - 84 - (x + 48);
      const nameText = ellipsize(ctx, pilot.name, nameMax - 30);
      ctx.fillText(nameText, x + 48, y + 21);
      if (pilot.badgeUrl || pilot.badgeText) {
        const badgeX = x + 48 + ctx.measureText(nameText).width + 5;
        const badge = pilot.badgeUrl ? loaded.get(pilot.badgeUrl) : undefined;
        if (badge) {
          ctx.drawImage(badge, badgeX, y + 6, 16, 16);
        } else if (pilot.badgeText) {
          ctx.fillStyle = ACCENT;
          ctx.font = `700 14px ${FONT}`;
          ctx.fillText(pilot.badgeText, badgeX, y + 21);
          ctx.fillStyle = TEXT;
          ctx.font = `600 20px ${FONT}`;
        }
      }
      // 第二行：舰船（损失时红色），右边是军团、联盟图标
      const iconsLeft = rightLost - 44;
      icon(ctx, pilot.corpIcon, iconsLeft, y + 24, 20);
      icon(ctx, pilot.allianceIcon, iconsLeft + 24, y + 24, 20);
      ctx.font = `400 16px ${FONT}`;
      ctx.fillStyle = pilot.lossRow ? LOSS_TEXT : MUTED;
      ctx.fillText(
        ellipsize(ctx, pilot.ship || pilot.sub, iconsLeft - 8 - (x + 48)),
        x + 48,
        y + 40,
      );
      ctx.textAlign = 'right';
      if (pilot.lost) {
        ctx.fillStyle = pilot.lossRow ? LOSS_TEXT : DANGER;
        ctx.font = `600 19px ${FONT}`;
        ctx.fillText(pilot.lost, rightLost, y + 22);
      }
      // 伤害：数值一行，占比小字在下一行
      const [damageText = '', percent = ''] = pilot.damage.split(' (');
      ctx.fillStyle = TEXT;
      ctx.font = `500 18px ${FONT}`;
      ctx.fillText(damageText, rightDmg, y + 22);
      ctx.fillStyle = MUTED;
      ctx.font = `400 14px ${FONT}`;
      ctx.fillText(percent.replace(')', ''), rightDmg, y + 40);
      y += PILOT_ROW;
    });
  });

  ctx.textAlign = 'right';
  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.footer, inner), width - PAD, height - 9);
  return canvas;
}

/** 链接预览图的固定尺寸（Discord 的大图预览比例 1.91:1） */
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
/** 预览图最多画几方、每方几行；多的写成省略 */
const OG_SIDES = 2;
const OG_ROWS = 7;
/** 第三方起放进右边窄卡片，最多几张；再多的写成省略 */
const OG_CARDS = 4;
const OG_STRIP = 214;

/**
 * 画链接预览图（固定 1200×630）：只放标题、总数字，前两方的头部和损失最大的几行，
 * 多出的方和飞行员写成「+N」。完整内容在 `renderShareCanvas` 画的那张里。
 */
export async function renderOgCanvas(model: ShareModel, scale = 1): Promise<HTMLCanvasElement> {
  const shown = model.columns.slice(0, OG_SIDES);
  const urls = new Set<string>();
  for (const column of shown) {
    for (const pilot of column.pilots.slice(0, OG_ROWS)) {
      for (const url of [pilot.shipIcon, pilot.podIcon, pilot.badgeUrl]) if (url) urls.add(url);
    }
  }
  const loaded = new Map<string, HTMLImageElement | undefined>(
    await Promise.all([...urls].map(async (url) => [url, await loadShareImage(url)] as const)),
  );
  const canvas = document.createElement('canvas');
  canvas.width = OG_WIDTH * scale;
  canvas.height = OG_HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unsupported');
  ctx.scale(scale, scale);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, OG_WIDTH, OG_HEIGHT);

  const pad = 16;
  const inner = OG_WIDTH - pad * 2;
  // 顶部
  ctx.fillStyle = PANEL;
  ctx.fillRect(pad, 12, inner, 86);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(pad, 12, 5, 86);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 40px ${FONT}`;
  const titleWidth = Math.min(inner * 0.46, 540);
  ctx.fillText(ellipsize(ctx, model.title, titleWidth), pad + 20, 56);
  ctx.fillStyle = MUTED;
  ctx.font = `400 20px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.subtitle, titleWidth), pad + 20, 84);
  const metricWidth = (inner - titleWidth - 56) / Math.max(1, model.metrics.length);
  model.metrics.forEach((metric, index) => {
    const cx = pad + 20 + titleWidth + 36 + metricWidth * (index + 0.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = index === 0 ? ACCENT : index === 1 ? DANGER : TEXT;
    ctx.font = `700 36px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.value, metricWidth - 6), cx, 54);
    ctx.fillStyle = MUTED;
    ctx.font = `400 18px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.label, metricWidth - 6), cx, 80);
  });

  const gap = 14;
  const top = 110;
  const extra = model.columns.slice(OG_SIDES, OG_SIDES + OG_CARDS);
  const strip = extra.length ? OG_STRIP + gap : 0;
  const colWidth = (inner - strip - gap * (shown.length - 1)) / Math.max(1, shown.length);
  const rowHeight = 46;
  const colHeight = OG_HEIGHT - top - 40;
  shown.forEach((column, index) => {
    const x = pad + index * (colWidth + gap);
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, top, colWidth, colHeight);
    ctx.fillStyle = column.color;
    ctx.fillRect(x, top, colWidth, 5);
    ctx.textAlign = 'right';
    ctx.font = `700 36px ${FONT}`;
    ctx.fillText(column.headline, x + colWidth - 12, top + 44);
    const headWidth = ctx.measureText(column.headline).width;
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 28px ${FONT}`;
    ctx.fillText(ellipsize(ctx, column.label, colWidth - 24 - headWidth - 8), x + 12, top + 40);

    const small = column.stats.slice(0, 4);
    const cell = (colWidth - 24) / Math.max(1, small.length);
    small.forEach((stat, i) => {
      const sx = x + 12 + i * cell;
      ctx.fillStyle = TEXT;
      ctx.font = `600 22px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.value, cell - 6), sx, top + 72);
      ctx.fillStyle = MUTED;
      ctx.font = `400 15px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.label, cell - 6), sx, top + 90);
    });
    const barY = top + 98;
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x + 12, barY, colWidth - 24, 22);
    if (column.efficiency !== null) {
      ctx.fillStyle = column.color;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x + 12, barY, (colWidth - 24) * Math.min(1, Math.max(0, column.efficiency)), 22);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = TEXT;
    ctx.font = `500 16px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(column.efficiencyText, x + colWidth / 2, barY + 17);

    let y = barY + 32;
    const rightLost = x + colWidth - 12;
    column.pilots.slice(0, OG_ROWS).forEach((pilot, row) => {
      if (pilot.lossRow) {
        ctx.fillStyle = LOSS_ROW;
        ctx.fillRect(x, y, colWidth, rowHeight);
      } else if (row % 2 === 1) {
        ctx.fillStyle = PANEL_ALT;
        ctx.fillRect(x, y, colWidth, rowHeight);
      }
      const image = pilot.shipIcon ? loaded.get(pilot.shipIcon) : undefined;
      if (image) ctx.drawImage(image, x + 8, y + 5, 36, 36);
      const pod = pilot.podIcon ? loaded.get(pilot.podIcon) : undefined;
      if (pod) ctx.drawImage(pod, x + 28, y + 25, 18, 18);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `600 21px ${FONT}`;
      const nameMax = colWidth - 56 - 120;
      ctx.fillText(ellipsize(ctx, pilot.name, nameMax), x + 52, y + 22);
      ctx.font = `400 16px ${FONT}`;
      ctx.fillStyle = pilot.lossRow ? LOSS_TEXT : MUTED;
      ctx.fillText(ellipsize(ctx, pilot.ship || pilot.sub, nameMax), x + 52, y + 41);
      ctx.textAlign = 'right';
      if (pilot.lost) {
        ctx.fillStyle = LOSS_TEXT;
        ctx.font = `600 22px ${FONT}`;
        ctx.fillText(pilot.lost, rightLost, y + 30);
      }
      y += rowHeight;
    });
    const hidden = column.pilots.length - OG_ROWS;
    if (hidden > 0) {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.font = `400 18px ${FONT}`;
      ctx.fillText(model.more.pilots(hidden), x + 12, y + 24);
    }
  });

  // 其余各方：右边一列窄卡片，只放拨名、损失、人数和效率
  if (extra.length) {
    const sx = pad + inner - OG_STRIP;
    const cardGap = 10;
    const cardHeight = (colHeight - cardGap * (extra.length - 1)) / extra.length;
    extra.forEach((column, index) => {
      const cy = top + index * (cardHeight + cardGap);
      ctx.fillStyle = PANEL;
      ctx.fillRect(sx, cy, OG_STRIP, cardHeight);
      ctx.fillStyle = column.color;
      ctx.fillRect(sx, cy, 5, cardHeight);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `700 22px ${FONT}`;
      ctx.fillText(ellipsize(ctx, column.label, OG_STRIP - 28), sx + 16, cy + 30);
      ctx.fillStyle = column.color;
      ctx.font = `700 30px ${FONT}`;
      ctx.fillText(ellipsize(ctx, column.headline, OG_STRIP - 28), sx + 16, cy + 66);
      const pilots = column.stats[0];
      if (pilots && cardHeight >= 100) {
        ctx.fillStyle = MUTED;
        ctx.font = `400 16px ${FONT}`;
        ctx.fillText(
          ellipsize(
            ctx,
            `${pilots.value} ${pilots.label} · ${column.efficiencyText}`,
            OG_STRIP - 28,
          ),
          sx + 16,
          cy + 90,
        );
      }
    });
  }

  ctx.font = `400 16px ${FONT}`;
  ctx.fillStyle = MUTED;
  const hiddenSides = model.columns.length - shown.length - extra.length;
  if (hiddenSides > 0) {
    ctx.textAlign = 'left';
    ctx.fillText(model.more.sides(hiddenSides), pad, OG_HEIGHT - 12);
  }
  ctx.textAlign = 'right';
  ctx.fillText(ellipsize(ctx, model.footer, inner * 0.6), OG_WIDTH - pad, OG_HEIGHT - 12);
  return canvas;
}

export const canvasToBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('toBlob failed'))),
      'image/png',
    ),
  );

/** 把 PNG 放进剪贴板；浏览器不支持或被拒绝时返回 false */
export async function copyImageBlob(blob: Blob): Promise<boolean> {
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) return false;
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

/** 复制失败时的退路：下载这张图 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
