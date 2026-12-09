import { sideColor } from './colors';
import type { SideStats } from './stats';
import type { Timeline } from './timeline';

/**
 * 分享图：把当前战报汇总画成一张 PNG，复制到剪贴板。
 * 分两步：`buildShareModel` 把统计整理成要画的文字和数字（纯函数，可测），`renderShareCanvas` 用画布画出来。
 */

export interface ShareInputRow {
  id: string;
  label: string;
  parties: string;
  stats: SideStats;
  ships: { name: string; flown: number; lost: number }[];
}

export interface ShareInput {
  title: string;
  subtitle: string;
  summary: string;
  columns: {
    side: string;
    pilots: string;
    kills: string;
    losses: string;
    iskKilled: string;
    iskLost: string;
    efficiency: string;
    points: string;
  };
  rows: ShareInputRow[];
  timeline: Timeline;
  timelineCaption: string;
  note: string;
  footer: string;
  formatIsk: (value: number) => string;
  shipLine: (name: string, flown: number, lost: number) => string;
}

export interface ShareRow {
  color: string;
  label: string;
  parties: string;
  cells: string[];
  ships: string;
}

export interface ShareModel {
  title: string;
  subtitle: string;
  summary: string;
  columns: string[];
  rows: ShareRow[];
  /** 每个时间段一根柱，柱里按拨堆叠 */
  bars: { color: string; value: number }[][];
  timelineCaption: string;
  note: string;
  footer: string;
}

const percent = (value: number | null) => (value === null ? '—' : `${(value * 100).toFixed(1)}%`);

const MAX_SHIPS = 4;

export function buildShareModel(input: ShareInput): ShareModel {
  const { columns } = input;
  const rows: ShareRow[] = input.rows.map((row, index) => ({
    color: sideColor(row.id, index),
    label: row.label,
    parties: row.parties,
    cells: [
      String(row.stats.pilots),
      String(row.stats.kills),
      String(row.stats.losses),
      input.formatIsk(row.stats.iskKilled),
      input.formatIsk(row.stats.iskLost),
      percent(row.stats.efficiency),
      `${Math.round(row.stats.pointsEarned)} / ${Math.round(row.stats.pointsLost)}`,
    ],
    ships: row.ships
      .slice(0, MAX_SHIPS)
      .map((ship) => input.shipLine(ship.name, ship.flown, ship.lost))
      .join('   '),
  }));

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
    columns: [
      columns.side,
      columns.pilots,
      columns.kills,
      columns.losses,
      columns.iskKilled,
      columns.iskLost,
      columns.efficiency,
      columns.points,
    ],
    rows,
    bars,
    timelineCaption: input.timelineCaption,
    note: input.note,
    footer: input.footer,
  };
}

const WIDTH = 1100;
const PAD = 32;
const ROW_HEIGHT = 74;
const HEADER_HEIGHT = 112;
const TABLE_HEAD = 34;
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

export function shareHeight(model: ShareModel): number {
  return (
    HEADER_HEIGHT +
    TABLE_HEAD +
    model.rows.length * ROW_HEIGHT +
    (model.bars.length ? TIMELINE_HEIGHT + 56 : 16) +
    72
  );
}

/** 画出分享图；`scale` 是像素倍数（高分屏更清晰） */
export function renderShareCanvas(model: ShareModel, scale = 2): HTMLCanvasElement {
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

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = TEXT;
  ctx.font = `700 26px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.title, WIDTH - PAD * 2), PAD, 52);
  ctx.fillStyle = MUTED;
  ctx.font = `400 15px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.subtitle, WIDTH - PAD * 2), PAD, 78);
  ctx.fillStyle = TEXT;
  ctx.fillText(ellipsize(ctx, model.summary, WIDTH - PAD * 2), PAD, 100);

  // 表头与各列的右边界
  const numberCols = [78, 78, 78, 118, 118, 96, 120];
  const right: number[] = [];
  let x = WIDTH - PAD;
  for (let i = numberCols.length - 1; i >= 0; i -= 1) {
    right[i] = x;
    x -= numberCols[i]!;
  }
  const nameRight = x - 12;

  let y = HEADER_HEIGHT;
  ctx.fillStyle = PANEL;
  ctx.fillRect(PAD - 8, y, WIDTH - PAD * 2 + 16, TABLE_HEAD);
  ctx.fillStyle = MUTED;
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(model.columns[0] ?? '', PAD + 8, y + 22);
  ctx.textAlign = 'right';
  numberCols.forEach((_, i) => ctx.fillText(model.columns[i + 1] ?? '', right[i]!, y + 22));
  y += TABLE_HEAD;

  for (const row of model.rows) {
    ctx.fillStyle = row.color;
    ctx.fillRect(PAD - 8, y + 8, 4, ROW_HEIGHT - 16);
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 17px ${FONT}`;
    ctx.fillText(row.label, PAD + 8, y + 28);
    ctx.fillStyle = MUTED;
    ctx.font = `400 13px ${FONT}`;
    ctx.fillText(ellipsize(ctx, row.parties, nameRight - PAD - 8), PAD + 8, y + 48);
    ctx.fillText(ellipsize(ctx, row.ships, WIDTH - PAD * 2 - 16), PAD + 8, y + 66);
    ctx.textAlign = 'right';
    ctx.fillStyle = TEXT;
    ctx.font = `500 16px ${FONT}`;
    row.cells.forEach((cell, i) => ctx.fillText(cell, right[i]!, y + 28));
    ctx.strokeStyle = LINE;
    ctx.beginPath();
    ctx.moveTo(PAD - 8, y + ROW_HEIGHT - 0.5);
    ctx.lineTo(WIDTH - PAD + 8, y + ROW_HEIGHT - 0.5);
    ctx.stroke();
    y += ROW_HEIGHT;
  }

  if (model.bars.length) {
    y += 16;
    ctx.textAlign = 'left';
    ctx.fillStyle = MUTED;
    ctx.font = `600 13px ${FONT}`;
    ctx.fillText(ellipsize(ctx, model.timelineCaption, WIDTH - PAD * 2), PAD, y + 12);
    y += 20;
    ctx.fillStyle = PANEL;
    ctx.fillRect(PAD, y, WIDTH - PAD * 2, TIMELINE_HEIGHT);
    const totals = model.bars.map((bar) => bar.reduce((sum, part) => sum + part.value, 0));
    const max = Math.max(1, ...totals);
    const barWidth = (WIDTH - PAD * 2) / model.bars.length;
    model.bars.forEach((bar, index) => {
      let top = y + TIMELINE_HEIGHT;
      for (const part of bar) {
        const h = Math.max(1.5, (part.value / max) * (TIMELINE_HEIGHT - 6));
        top -= h;
        ctx.fillStyle = part.color;
        ctx.fillRect(PAD + index * barWidth, top, Math.max(0.5, barWidth - 1), h);
      }
    });
    y += TIMELINE_HEIGHT + 8;
  }

  ctx.textAlign = 'left';
  ctx.fillStyle = MUTED;
  ctx.font = `400 12px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.note, WIDTH - PAD * 2), PAD, height - 34);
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
