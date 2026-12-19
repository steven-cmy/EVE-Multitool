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
/** 每边最多画的飞行员行数；多出的折成一行「+N 名飞行员」 */
export const MAX_PILOTS = 15;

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
    const pilots = ordered.slice(0, MAX_PILOTS).map((pilot) => ({
      shipIcon: pilot.shipIcon,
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
      morePilots:
        row.pilots.length > pilots.length
          ? labels.morePilots(row.pilots.length - pilots.length)
          : '',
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

/** 一边的宽度：两边并排共 1200 逻辑像素，单边 640，三边及以上每列 560 */
const WIDTH_TWO = 1200;
const WIDTH_ONE = 640;
const COL_MANY = 560;
const COL_GAP = 16;
const PAD = 16;
const HEADER_HEIGHT = 92;
const COL_HEAD = 112;
const GROUP_ROW = 30;
const PILOT_HEAD = 26;
const PILOT_ROW = 48;
const FONT =
  '"Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, sans-serif';

const BG = '#0a1118';
const PANEL = '#111d27';
const PANEL_ALT = '#0e1822';
const LOSS_ROW = 'rgba(232, 80, 80, 0.16)';
const LINE = '#25404f';
const TEXT = '#d3dee7';
const MUTED = '#7e94a2';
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
  (column.groups.length ? 6 + column.groups.length * GROUP_ROW + 6 : 0) +
  PILOT_HEAD +
  column.pilots.length * PILOT_ROW +
  (column.morePilots ? 30 : 0) +
  8;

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
  return HEADER_HEIGHT + tallest + 10 + 34;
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
  ctx.fillRect(PAD, 12, inner, HEADER_HEIGHT - 16);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(PAD, 12, 4, HEADER_HEIGHT - 16);
  ctx.textAlign = 'left';
  ctx.fillStyle = TEXT;
  ctx.font = `700 28px ${FONT}`;
  const titleWidth = Math.min(inner * 0.4, 520);
  ctx.fillText(ellipsize(ctx, model.title, titleWidth), PAD + 18, 50);
  ctx.fillStyle = MUTED;
  ctx.font = `400 17px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.subtitle, titleWidth), PAD + 18, 78);
  const metricArea = inner - titleWidth - 50;
  const metricWidth = metricArea / Math.max(1, model.metrics.length);
  model.metrics.forEach((metric, index) => {
    const cx = PAD + 18 + titleWidth + 30 + metricWidth * (index + 0.5);
    ctx.textAlign = 'center';
    ctx.fillStyle = index === 0 ? ACCENT : index === 1 ? DANGER : TEXT;
    ctx.font = `700 34px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.value, metricWidth - 8), cx, 56);
    ctx.fillStyle = MUTED;
    ctx.font = `400 16px ${FONT}`;
    ctx.fillText(ellipsize(ctx, metric.label, metricWidth - 8), cx, 80);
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
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(column.headline, x + colWidth - 12, top + 40);
    const headWidth = ctx.measureText(column.headline).width;
    ctx.textAlign = 'left';
    ctx.fillStyle = TEXT;
    ctx.font = `700 22px ${FONT}`;
    ctx.fillText(ellipsize(ctx, column.label, colWidth - 24 - headWidth - 8), x + 12, top + 38);

    // 四项小统计排成一行
    const small = column.stats.slice(0, 4);
    const cell = (colWidth - 24) / Math.max(1, small.length);
    small.forEach((stat, i) => {
      const sx = x + 12 + i * cell;
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `600 18px ${FONT}`;
      const value = ellipsize(ctx, stat.value, cell - 8);
      ctx.fillText(value, sx, top + 66);
      const valueWidth = ctx.measureText(value).width;
      ctx.fillStyle = MUTED;
      ctx.font = `400 14px ${FONT}`;
      ctx.fillText(
        ellipsize(ctx, stat.label, cell - valueWidth - 12),
        sx + valueWidth + 4,
        top + 66,
      );
    });

    // 效率条
    const barY = top + 78;
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x + 12, barY, colWidth - 24, 22);
    if (column.efficiency !== null) {
      ctx.fillStyle = column.color;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(x + 12, barY, (colWidth - 24) * Math.min(1, Math.max(0, column.efficiency)), 22);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = TEXT;
    ctx.font = `500 15px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillText(column.efficiencyText, x + colWidth / 2, barY + 16);

    let y = top + COL_HEAD;
    ctx.textAlign = 'left';
    if (column.groups.length) {
      y += 6;
      for (const group of column.groups) {
        if (!group.text) {
          y += GROUP_ROW;
          continue;
        }
        icon(ctx, group.icon, x + 12, y + 2, 26);
        ctx.fillStyle = TEXT;
        ctx.font = `500 18px ${FONT}`;
        const text = ellipsize(ctx, group.text, colWidth - 64);
        ctx.fillText(text, x + 46, y + 21);
        if (group.sub) {
          const used = ctx.measureText(text).width;
          ctx.fillStyle = MUTED;
          ctx.font = `400 15px ${FONT}`;
          ctx.fillText(
            ellipsize(ctx, `· ${group.sub}`, Math.max(0, colWidth - 64 - used - 8)),
            x + 46 + used + 8,
            y + 21,
          );
        }
        y += GROUP_ROW;
      }
      y += 6;
    }

    // 飞行员表头
    ctx.fillStyle = PANEL_ALT;
    ctx.fillRect(x, y, colWidth, PILOT_HEAD);
    ctx.fillStyle = MUTED;
    ctx.font = `600 14px ${FONT}`;
    const rightDmg = x + colWidth - 12 - 64 - 6;
    const rightLost = rightDmg - 118;
    ctx.textAlign = 'right';
    ctx.fillText(column.heads.lost, rightLost, y + 19);
    ctx.fillText(column.heads.damage, rightDmg, y + 19);
    y += PILOT_HEAD;

    column.pilots.forEach((pilot, row) => {
      if (pilot.lossRow) {
        ctx.fillStyle = LOSS_ROW;
        ctx.fillRect(x, y, colWidth, PILOT_ROW);
      } else if (row % 2 === 1) {
        ctx.fillStyle = PANEL_ALT;
        ctx.fillRect(x, y, colWidth, PILOT_ROW);
      }
      icon(ctx, pilot.shipIcon, x + 8, y + 6, 36);
      ctx.textAlign = 'left';
      ctx.fillStyle = TEXT;
      ctx.font = `600 20px ${FONT}`;
      const nameMax = rightLost - 90 - (x + 52);
      const nameText = ellipsize(ctx, pilot.name, nameMax - 40);
      ctx.fillText(nameText, x + 52, y + 22);
      if (pilot.badgeUrl || pilot.badgeText) {
        const badgeX = x + 52 + ctx.measureText(nameText).width + 6;
        const badge = pilot.badgeUrl ? loaded.get(pilot.badgeUrl) : undefined;
        if (badge) {
          ctx.drawImage(badge, badgeX, y + 7, 16, 16);
        } else if (pilot.badgeText) {
          ctx.fillStyle = ACCENT;
          ctx.font = `700 14px ${FONT}`;
          ctx.fillText(pilot.badgeText, badgeX, y + 22);
          ctx.fillStyle = TEXT;
          ctx.font = `600 20px ${FONT}`;
        }
      }
      // 第二行：舰船（损失时红色）· 军团联盟
      ctx.font = `400 16px ${FONT}`;
      let subX = x + 52;
      if (pilot.lossRow && pilot.ship) {
        const ship = ellipsize(ctx, pilot.ship, nameMax);
        ctx.fillStyle = LOSS_TEXT;
        ctx.fillText(ship, subX, y + 41);
        subX += ctx.measureText(ship).width;
        if (pilot.org) {
          ctx.fillStyle = MUTED;
          ctx.fillText(
            ellipsize(ctx, ` · ${pilot.org}`, Math.max(0, nameMax - (subX - (x + 52)))),
            subX,
            y + 41,
          );
        }
      } else {
        ctx.fillStyle = MUTED;
        ctx.fillText(ellipsize(ctx, pilot.sub, nameMax), subX, y + 41);
      }
      ctx.textAlign = 'right';
      if (pilot.lost) {
        ctx.fillStyle = pilot.lossRow ? LOSS_TEXT : DANGER;
        ctx.font = `600 19px ${FONT}`;
        ctx.fillText(pilot.lost, rightLost, y + 30);
      }
      ctx.fillStyle = TEXT;
      ctx.font = `400 17px ${FONT}`;
      ctx.fillText(pilot.damage, rightDmg + 4, y + 30);
      icon(ctx, pilot.corpIcon, x + colWidth - 12 - 56, y + 10, 28);
      icon(ctx, pilot.allianceIcon, x + colWidth - 12 - 28, y + 10, 28);
      y += PILOT_ROW;
    });
    if (column.morePilots) {
      ctx.textAlign = 'left';
      ctx.fillStyle = MUTED;
      ctx.font = `400 16px ${FONT}`;
      ctx.fillText(column.morePilots, x + 12, y + 21);
    }
  });

  ctx.textAlign = 'right';
  ctx.fillStyle = MUTED;
  ctx.font = `400 13px ${FONT}`;
  ctx.fillText(ellipsize(ctx, model.footer, inner), width - PAD, height - 12);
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
