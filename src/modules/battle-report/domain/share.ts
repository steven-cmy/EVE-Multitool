import { sideColor } from './colors';
import type { SideStats } from './stats';
import type { Timeline } from './timeline';

/**
 * 分享图：把当前战报汇总画成一张竖向的 PNG（带联盟/军团和舰船图标），复制到剪贴板。
 * 分两步：`buildShareModel` 把统计整理成要画的文字、数字和图标地址（纯函数，可测），
 * `renderShareCanvas` 先加载图标再用画布画出来；图标加载失败时只留空位，不影响出图。
 */

export interface ShareInputRow {
  id: string;
  label: string;
  stats: SideStats;
  /** 联盟/军团：图标地址、名称、参战人数 */
  groups: { icon?: string; name: string; pilots: number }[];
  ships: { icon?: string; name: string; flown: number; lost: number }[];
}

export interface ShareInput {
  title: string;
  subtitle: string;
  summary: string;
  labels: {
    pilots: string;
    kills: string;
    losses: string;
    iskKilled: string;
    iskLost: string;
    efficiency: string;
    points: string;
    shipsLost: string;
    damage: string;
    moreGroups: (count: number) => string;
  };
  rows: ShareInputRow[];
  timeline: Timeline;
  timelineCaption: string;
  note: string;
  footer: string;
  formatIsk: (value: number) => string;
  formatDamage: (value: number) => string;
  shipLine: (flown: number, lost: number) => string;
}

export interface ShareRow {
  color: string;
  label: string;
  pilots: string;
  /** 标签与数值，按 3 列排 */
  stats: { label: string; value: string }[];
  groups: { icon?: string; text: string }[];
  ships: { icon?: string; name: string; counts: string }[];
}

export interface ShareModel {
  title: string;
  subtitle: string;
  summary: string;
  rows: ShareRow[];
  /** 每个时间段一根柱，柱里按拨堆叠 */
  bars: { color: string; value: number }[][];
  timelineCaption: string;
  note: string;
  footer: string;
}

const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

const MAX_GROUPS = 6;
const MAX_SHIPS = 12;

export function buildShareModel(input: ShareInput): ShareModel {
  const { labels } = input;
  const rows: ShareRow[] = input.rows.map((row, index) => {
    const { stats } = row;
    const shown = row.groups.slice(0, MAX_GROUPS);
    const groups = shown.map((group) => ({
      icon: group.icon,
      text: `(${group.pilots}) ${group.name}`,
    }));
    if (row.groups.length > shown.length) {
      groups.push({ icon: undefined, text: labels.moreGroups(row.groups.length - shown.length) });
    }
    return {
      color: sideColor(row.id, index),
      label: row.label,
      pilots: `${stats.pilots} ${labels.pilots}`,
      stats: [
        { label: labels.iskLost, value: input.formatIsk(stats.iskLost) },
        { label: labels.iskKilled, value: input.formatIsk(stats.iskKilled) },
        { label: labels.efficiency, value: percent(stats.efficiency) },
        { label: labels.shipsLost, value: String(stats.shipsLost) },
        { label: labels.damage, value: input.formatDamage(stats.damageDone) },
        {
          label: labels.points,
          value: `${Math.round(stats.pointsEarned)} / ${Math.round(stats.pointsLost)}`,
        },
      ],
      groups,
      ships: row.ships.slice(0, MAX_SHIPS).map((ship) => ({
        icon: ship.icon,
        name: ship.name,
        counts: input.shipLine(ship.flown, ship.lost),
      })),
    };
  });

  const colors = new Map(input.rows.map((row, index) => [row.id, sideColor(row.id, index)]));
  const bars = input.timeline.buckets.map((bucket) =>
    [...colors.entries()].flatMap(([id, color]) => {
      const value = bucket.bySide.get(id)?.iskLost ?? 0;
      return value > 0 ? [{ color, value }] : [];
    }),
  );

  return {
    title: input.title,
    subtitle: input.subtitle,
    summary: input.summary,
    rows,
    bars,
    timelineCaption: input.timelineCaption,
    note: input.note,
    footer: input.footer,
  };
}

const WIDTH = 760;
const PAD = 28;
const HEADER_HEIGHT = 118;
const SIDE_HEAD = 44;
const STAT_ROW = 46;
const GROUP_ROW = 32;
const SHIP_COLS = 4;
const SHIP_ROW = 64;
const SIDE_GAP = 22;
const TIMELINE_HEIGHT = 110;
const FONT =
  '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

const BG = '#0d1a22';
const PANEL = '#13242e';
const LINE = '#25404f';
const TEXT = '#cbd8e2';
const MUTED = '#7e94a2';
const ACCENT = '#f0a830';

/** 文字太宽时截断并加省略号 */
export function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

const rowHeight = (row: ShareRow): number =>
  SIDE_HEAD +
  Math.ceil(row.stats.length / 3) * STAT_ROW +
  (row.groups.length ? 8 + row.groups.length * GROUP_ROW : 0) +
  (row.ships.length ? 12 + Math.ceil(row.ships.length / SHIP_COLS) * SHIP_ROW : 0) +
  14;

export function shareHeight(model: ShareModel): number {
  const sides = model.rows.reduce((sum, row) => sum + rowHeight(row) + SIDE_GAP, 0);
  return HEADER_HEIGHT + sides + (model.bars.length ? TIMELINE_HEIGHT + 48 : 8) + 72;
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
  for (const row of model.rows) {
    for (const item of [...row.groups, ...row.ships]) if (item.icon) urls.add(item.icon);
  }
  const loaded = new Map<string, HTMLImageElement | undefined>(
    await Promise.all([...urls].map(async (url) => [url, await loadShareImage(url)] as const)),
  );
  const icon = (ctx: CanvasRenderingContext2D, url: string | undefined, x: number, y: number, size: number) => {
    const image = url ? loaded.get(url) : undefined;
    if (image) {
      ctx.drawImage(image, x, y, size, size);
    } else {
      ctx.strokeStyle = LINE;
      ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
    }
  };

  const height = shareHeight(model);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unsupported');
  ctx.scale(scale, scale);

  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, 0, 120, 3);

  const inner = WIDTH - PAD * 2;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 24px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.title, inner), PAD, 52);
  ctx.fillStyle = MUTED;
  ctx.font = `400 14px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.subtitle, inner), PAD, 78);
  ctx.fillStyle = TEXT;
  ctx.fillText(ellipsize(ctx, model.summary, inner), PAD, 100);

  let y = HEADER_HEIGHT;
  for (const row of model.rows) {
    const blockHeight = rowHeight(row);
    ctx.fillStyle = PANEL;
    ctx.fillRect(PAD - 8, y, inner + 16, blockHeight);
    ctx.fillStyle = row.color;
    ctx.fillRect(PAD - 8, y, inner + 16, 3);

    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText(row.label, PAD + 4, y + 30);
    ctx.fillStyle = MUTED;
    ctx.font = `400 14px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText(row.pilots, PAD + inner - 4, y + 30);

    let top = y + SIDE_HEAD;
    const colWidth = (inner - 8) / 3;
    row.stats.forEach((stat, index) => {
      const x = PAD + 4 + (index % 3) * colWidth;
      const rowTop = top + Math.floor(index / 3) * STAT_ROW;
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.font = `400 12px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.label, colWidth - 8), x, rowTop + 14);
      ctx.fillStyle = TEXT;
      ctx.font = `600 17px ${FONT}`;
      ctx.fillText(ellipsize(ctx, stat.value, colWidth - 8), x, rowTop + 36);
    });
    top += Math.ceil(row.stats.length / 3) * STAT_ROW;

    if (row.groups.length) {
      top += 8;
      for (const group of row.groups) {
        icon(ctx, group.icon, PAD + 4, top + 3, 24);
        ctx.textAlign = 'left';
        ctx.fillStyle = TEXT;
        ctx.font = `400 14px ${FONT}`;
        ctx.fillText(ellipsize(ctx, group.text, inner - 44), PAD + 36, top + 21);
        top += GROUP_ROW;
      }
    }

    if (row.ships.length) {
      top += 12;
      const cell = (inner - 8) / SHIP_COLS;
      row.ships.forEach((ship, index) => {
        const x = PAD + 4 + (index % SHIP_COLS) * cell;
        const cellTop = top + Math.floor(index / SHIP_COLS) * SHIP_ROW;
        icon(ctx, ship.icon, x, cellTop + 4, 44);
        ctx.textAlign = 'left';
        ctx.fillStyle = TEXT;
        ctx.font = `500 13px ${FONT}`;
        ctx.fillText(ellipsize(ctx, ship.name, cell - 58), x + 52, cellTop + 24);
        ctx.fillStyle = MUTED;
        ctx.font = `400 13px ${FONT}`;
        ctx.fillText(ship.counts, x + 52, cellTop + 44);
      });
    }
    y += blockHeight + SIDE_GAP;
  }

  if (model.bars.length) {
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(ellipsize(ctx, model.timelineCaption, inner), PAD, y + 12);
    y += 20;
    ctx.fillStyle = PANEL;
    ctx.fillRect(PAD, y, inner, TIMELINE_HEIGHT);
    const totals = model.bars.map((bar) => bar.reduce((sum, part) => sum + part.value, 0));
    const max = Math.max(1, ...totals);
    const barWidth = inner / model.bars.length;
    model.bars.forEach((bar, index) => {
      let barTop = y + TIMELINE_HEIGHT;
      for (const part of bar) {
        const h = Math.max(1.5, (part.value / max) * (TIMELINE_HEIGHT - 6));
        barTop -= h;
        ctx.fillStyle = part.color;
        ctx.fillRect(PAD + index * barWidth, barTop, Math.max(0.5, barWidth - 1), h);
      }
    });
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.note, inner), PAD, height - 34);
  ctx.fillText(model.footer, PAD, height - 14);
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
