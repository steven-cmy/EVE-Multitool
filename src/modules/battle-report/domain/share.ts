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
  };
  rows: ShareInputRow[];
  /** 右下角署名，由调用方按当前语言写好 */
  footer: string;
  formatIsk: (value: number) => string;
  formatDamage: (value: number) => string;
}

export interface SharePilotLine {
  shipIcon?: string;
  corpIcon?: string;
  allianceIcon?: string;
  name: string;
  badgeUrl?: string;
  badgeText?: string;
  sub: string;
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
  morePilots: string;
  heads: { lost: string; damage: string };
}

export interface ShareModel {
  title: string;
  subtitle: string;
  metrics: { label: string; value: string }[];
  columns: ShareColumn[];
  footer: string;
}

const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

/** 每边最多显示的势力数；再加一行写「还有 N 人」，两边都占满这几行，高度才一致 */
const MAX_GROUPS = 3;
/** 下半部分的列表按条数增长，没有人为上限；只留一个防止画布超过浏览器限制的保险值 */
const MAX_PILOTS = 250;

export function buildShareModel(input: ShareInput): ShareModel {
  const { labels } = input;
  const columns: ShareColumn[] = input.rows.map((row, index) => {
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
    while (groups.length < MAX_GROUPS) groups.push({ icon: undefined, text: '', sub: '' });
    groups.push({
      icon: undefined,
      text: hiddenPeople > 0 ? labels.morePeople(hiddenPeople) : '',
      sub: '',
    });
    const pilots = row.pilots.slice(0, MAX_PILOTS).map((pilot) => ({
      shipIcon: pilot.shipIcon,
      corpIcon: pilot.corpIcon,
      allianceIcon: pilot.allianceIcon,
      name: pilot.name,
      badgeUrl: pilot.badgeUrl,
      badgeText: pilot.badgeText,
      sub: [pilot.shipName, pilot.org].filter(Boolean).join(' · '),
      lost: pilot.losses > 0 ? input.formatIsk(pilot.lostValue) : '',
      damage:
        pilot.damage > 0
          ? `${input.formatDamage(pilot.damage)} (${percent(row.damage > 0 ? pilot.damage / row.damage : 0)})`
          : '',
    }));
    return {
      color: sideColor(row.id, index),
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
      morePilots:
        row.pilots.length > pilots.length ? labels.morePilots(row.pilots.length - pilots.length) : '',
      heads: { lost: labels.lostValue, damage: labels.damage },
    };
  });

  return {
    title: input.title,
    subtitle: input.subtitle,
    metrics: input.metrics,
    columns,
    footer: input.footer,
  };
}

const COL_WIDTH = 720;
const COL_GAP = 20;
const PAD = 28;
const HEADER_HEIGHT = 120;
const COL_HEAD = 168;
const GROUP_ROW = 34;
const PILOT_HEAD = 30;
const PILOT_ROW = 54;
const FONT =
  '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

const BG = '#0a1118';
const PANEL = '#111d27';
const PANEL_ALT = '#0e1822';
const LINE = '#25404f';
const TEXT = '#d3dee7';
const MUTED = '#7e94a2';
const ACCENT = '#f0a830';
const DANGER = '#e8744a';

/** 文字太宽时截断并加省略号 */
export function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

const columnHeight = (column: ShareColumn): number =>
  COL_HEAD +
  (column.groups.length ? 8 + column.groups.length * GROUP_ROW + 8 : 0) +
  PILOT_HEAD +
  column.pilots.length * PILOT_ROW +
  (column.morePilots ? 30 : 0) +
  10;

export const shareWidth = (model: ShareModel): number =>
  PAD * 2 + model.columns.length * COL_WIDTH + Math.max(0, model.columns.length - 1) * COL_GAP;

export function shareHeight(model: ShareModel): number {
  const tallest = Math.max(0, ...model.columns.map(columnHeight));
  return HEADER_HEIGHT + tallest + 12 + 44;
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
      for (const url of [pilot.shipIcon, pilot.corpIcon, pilot.allianceIcon, pilot.badgeUrl])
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
  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unsupported');
  ctx.scale(scale, scale);
  const inner = width - PAD * 2;

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = 'alphabetic';

  // 顶部：位置与时间，右边几个大数字
  ctx.fillStyle = PANEL;
  ctx.fillRect(PAD, 20, inner, HEADER_HEIGHT - 28);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(PAD, 20, 4, HEADER_HEIGHT - 28);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 26px ${FONT}`;
  const titleWidth = Math.min(inner * 0.4, 520);
  ctx.fillText(ellipsize(ctx, model.title, titleWidth), PAD + 24, 62);
  ctx.fillStyle = MUTED;
  ctx.font = `400 15px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.subtitle, titleWidth), PAD + 24, 92);
  const metricArea = inner - titleWidth - 60;
  const metricWidth = metricArea / Math.max(1, model.metrics.length);
  model.metrics.forEach((metric, index) => {
    const cx = PAD + 24 + titleWidth + 36 + metricWidth * (index + 0.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = index === 0 ? ACCENT : index === 1 ? DANGER : TEXT;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.value, metricWidth - 8), cx, 70);
    ctx.fillStyle = MUTED;
    ctx.font = `400 14px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.label, metricWidth - 8), cx, 94);
  });

  const top = HEADER_HEIGHT;
  const colHeight = Math.max(0, ...model.columns.map(columnHeight));
  model.columns.forEach((column, index) => {
    const x = PAD + index * (COL_WIDTH + COL_GAP);
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, top, COL_WIDTH, colHeight);
    ctx.fillStyle = column.color;
    ctx.fillRect(x, top, COL_WIDTH, 4);

    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText(ellipsize(ctx, column.label, COL_WIDTH - 32), x + 16, top + 36);
    ctx.fillStyle = column.color;
    ctx.font = `700 40px ${FONT}`;
    ctx.fillText(column.headline, x + 16, top + 82);
    const headWidth = ctx.measureText(column.headline).width;
    ctx.fillStyle = MUTED;
    ctx.font = `400 14px ${FONT}`;
    ctx.fillText(column.headlineLabel, x + 16 + headWidth + 8, top + 82);

    // 统计：3 列 × 2 行
    const cell = (COL_WIDTH - 32) / 3;
    column.stats.forEach((stat, i) => {
      const sx = x + 16 + (i % 3) * cell;
      const sy = top + 100 + Math.floor(i / 3) * 26;
      ctx.fillStyle = TEXT;
      ctx.font = `600 17px ${FONT}`;
      ctx.textAlign = 'left';
      ctx.fillText(stat.value, sx, sy + 12);
      const valueWidth = ctx.measureText(stat.value).width;
      ctx.fillStyle = MUTED;
      ctx.font = `400 13px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.label, cell - valueWidth - 14), sx + valueWidth + 6, sy + 12);
    });

    // 效率条
    const barY = top + COL_HEAD - 26;
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x + 16, barY, COL_WIDTH - 32, 18);
    if (column.efficiency !== null) {
      ctx.fillStyle = column.color;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x + 16, barY, (COL_WIDTH - 32) * Math.min(1, Math.max(0, column.efficiency)), 18);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = TEXT;
    ctx.font = `500 12px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(column.efficiencyText, x + COL_WIDTH / 2, barY + 13);

    let y = top + COL_HEAD;
    ctx.textAlign = 'left';
    if (column.groups.length) {
      y += 8;
      for (const group of column.groups) {
        if (!group.text) {
          y += GROUP_ROW;
          continue;
        }
        icon(ctx, group.icon, x + 16, y + 3, 28);
        ctx.fillStyle = TEXT;
        ctx.font = `500 15px ${FONT}`;
        const text = ellipsize(ctx, group.text, COL_WIDTH - 76);
        ctx.fillText(text, x + 54, y + 23);
        if (group.sub) {
          const used = ctx.measureText(text).width;
          ctx.fillStyle = MUTED;
          ctx.font = `400 13px ${FONT}`;
          ctx.fillText(
            ellipsize(ctx, `· ${group.sub}`, Math.max(0, COL_WIDTH - 76 - used - 8)),
            x + 54 + used + 8,
            y + 23,
          );
        }
        y += GROUP_ROW;
      }
      y += 8;
    }

    // 飞行员表头
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x, y, COL_WIDTH, PILOT_HEAD);
    ctx.fillStyle = MUTED;
    ctx.font = `600 12px ${FONT}`;
    const rightDmg = x + COL_WIDTH - 16 - 64 - 8;
    const rightLost = rightDmg - 112;
    ctx.textAlign = 'right';
    ctx.fillText(column.heads.lost, rightLost, y + 20);
    ctx.fillText(column.heads.damage, rightDmg, y + 20);
    y += PILOT_HEAD;

    column.pilots.forEach((pilot, row) => {
      if (row % 2 === 1) {
        ctx.fillStyle = PANEL_ALT;
        ctx.fillRect(x, y, COL_WIDTH, PILOT_ROW);
      }
      icon(ctx, pilot.shipIcon, x + 10, y + 7, 40);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `600 16px ${FONT}`;
      const nameMax = rightLost - 70 - (x + 60);
      const nameText = ellipsize(ctx, pilot.name, nameMax - 40);
      ctx.fillText(nameText, x + 60, y + 24);
      if (pilot.badgeUrl || pilot.badgeText) {
        const badgeX = x + 60 + ctx.measureText(nameText).width + 6;
        const badge = pilot.badgeUrl ? loaded.get(pilot.badgeUrl) : undefined;
        if (badge) {
          ctx.drawImage(badge, badgeX, y + 10, 16, 16);
        } else if (pilot.badgeText) {
          ctx.fillStyle = ACCENT;
          ctx.font = `700 12px ${FONT}`;
          ctx.fillText(pilot.badgeText, badgeX, y + 24);
          ctx.fillStyle = TEXT;
          ctx.font = `600 16px ${FONT}`;
        }
      }
      ctx.fillStyle = MUTED;
      ctx.font = `400 13px ${FONT}`;
      ctx.fillText(ellipsize(ctx, pilot.sub, nameMax), x + 60, y + 43);
      ctx.textAlign = 'right';
      if (pilot.lost) {
        ctx.fillStyle = DANGER;
        ctx.font = `500 15px ${FONT}`;
        ctx.fillText(pilot.lost, rightLost, y + 32);
      }
      ctx.fillStyle = TEXT;
      ctx.font = `400 14px ${FONT}`;
      ctx.fillText(pilot.damage, rightDmg + 4, y + 32);
      icon(ctx, pilot.corpIcon, x + COL_WIDTH - 16 - 56, y + 13, 28);
      icon(ctx, pilot.allianceIcon, x + COL_WIDTH - 16 - 28, y + 13, 28);
      y += PILOT_ROW;
    });
    if (column.morePilots) {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.font = `400 13px ${FONT}`;
      ctx.fillText(column.morePilots, x + 16, y + 20);
    }
  });

  ctx.textAlign = 'right';
  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.footer, inner), width - PAD, height - 16);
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
