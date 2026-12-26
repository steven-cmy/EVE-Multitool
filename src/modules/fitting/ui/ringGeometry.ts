/**
 * 装配圆环的几何规则。数值对照游戏装配窗口的截图和客户端贴图量出。
 *
 * 所有长度以黑圈外沿半径 R 为 1，角度从正上方起算、顺时针（度）。尺寸只有两种来源：
 * - TEX：环底贴图的像素（fittingbase 等，512 像素见方，黑圈外沿在半径 232 像素处），环带、黑圈、资源弧用它；
 * - UI：客户端的布局像素（环底画成 640 见方，所以 R = 290），格子、图标、硬点、记号用它。
 *
 * 1. 高、中、低槽各有 8 个位置，角距相同（TILE_PITCH），从象限的逆时针一端按顺时针排：
 *    高槽左→右、中槽上→下、低槽右→左。每组第一格的角度见 FIRST：游戏里三组都不是严格对称于中轴。
 *    装备格是环带上的一段扇环：内外两条边是同心圆弧，两条侧边沿半径方向，格子之间留有空隙。
 * 2. 左象限从上往下（逆时针）排：先是改装件，角距和装备相同；
 *    往下是子系统（T3 巡洋，4 个）或模式（T3 驱逐，3 个），以 LEFT_REST 为中心排开。
 *    建筑的服务槽（最多 8 个）左象限放不下，单独排在环带内侧、圆盘下半部的一段弧上，从左到右。
 * 3. 径向：全息圆盘（舰船画面）铺满整个圆，外圈盖一条半透明的环带，再外面是实心黑圈。
 *    格子和它外侧的弹药小格都落在环带里；黑圈里只放资源弧和硬点。
 * 4. 装备格的“上”永远朝外（弹药小格在外侧，开启标记在内侧），底板和空槽图标跟着旋转，装备图标和组号始终正立。
 *    装备图标比格子大，以格子中心为中心叠在格子上；组号贴着格子内侧的逆时针一角，跟着格子转位置。
 * 5. 黑圈里的资源弧和硬点：
 *    - 电网 + CPU 共用右下象限（90° → 180°），在对角线 135° 分开：电网在上半段、CPU 在下半段，
 *      都从 135° 往两头点亮；校准值弧在左上，从上往下点亮；
 *    - 炮台 / 发射器硬点：图标放在左上 / 右上的缺口里，点阵从图标往正上方排，已用的点实心，空的点空心。
 */

export type RingRack = 'high' | 'medium' | 'low' | 'rig' | 'subsystem' | 'mode' | 'service';

/** 环底贴图的 1 像素 */
const TEX = 1 / 232;
/** 客户端布局的 1 像素 */
const UI = 1 / 290;

export const RING = {
  /** 半透明环的内沿、外沿（外沿也是黑圈的内沿） */
  BAND_INNER: 171.7 * TEX,
  TRACK_OUTER: 214.3 * TEX,
  /** 高、中、低槽每组的位置数 */
  QUADRANT_SLOTS: 8,
  /** 装备格：中线半径、径向高、占的角度、相邻格的角距（度） */
  TILE_R: 240 * UI,
  TILE_H: 43 * UI,
  TILE_SPAN: 8.6,
  TILE_PITCH: 10.25,
  /** 装备图标、空槽图标、组号的边长 */
  TILE_ICON: 48 * UI,
  EMPTY_ICON: 24 * UI,
  GROUP: 16 * UI,
  /** 组号的半径和相对格子中线的角度 */
  GROUP_R: 225 * UI,
  GROUP_TURN: -2.5,
  /** 弹药小格：外弧半径、高、四格合起来的角度（比格子略宽）、小格之间的缝 */
  AMMO_OUTER: 267 * UI,
  AMMO_H: 4.6 * UI,
  AMMO_SPAN: 8.9,
  AMMO_SEAM: 0.45,
  /** 子系统的角距（比其他槽位宽） */
  SUB_PITCH: 12.73,
  /** 槽位组记号：边长、中心半径 */
  MARK: 16.5 * UI,
  MARK_R: 243 * UI,
  /** 建筑服务槽的八角框边长、间隙、中心半径 */
  SERVICE: 0.13,
  SERVICE_GAP: 0.03,
  SERVICE_R: 0.63,
  /** 建筑量子核心槽的中心半径（正下方，服务槽里侧） */
  CORE_R: 0.42,
  /** 模式按钮：直径、间隙、中心半径 */
  MODE_D: 0.085,
  MODE_GAP: 0.06,
  MODE_R: 0.8345,
  /** 资源弧：色带的内外沿；刻度从内沿起，短、长刻度的外端 */
  GAUGE_IN: 217 * TEX,
  GAUGE_OUT: 227 * TEX,
  TICK_SHORT: 223 * TEX,
  TICK_LONG: 228.5 * TEX,
  /** 资源弧刻度的角距（度），每 10 个一根长刻度；和客户端 fittingbase_overlay 一致 */
  TICK_PITCH: 1.125,
  /** 硬点：图标宽和半径，点的直径和半径，图标到第一个点、点之间的角距（度） */
  HP_ICON: 14 * UI,
  HP_ICON_R: 276 * UI,
  HP_DOT: 9 * UI,
  HP_DOT_R: 278 * UI,
  HP_FIRST: 4.7,
  HP_PITCH: 3,
} as const;

const deg = (rad: number): number => (rad * 180) / Math.PI;

export interface TileShape {
  /** 格子内外弧半径、中线半径 */
  inner: number;
  outer: number;
  radius: number;
  /** 一个格子占的角度（度） */
  span: number;
  /** 弹药小格的内外弧半径和占的角度（度） */
  ammoInner: number;
  ammoOuter: number;
  ammoSpan: number;
}

/** 装备格形状（扇环） */
export const tileShape = (): TileShape => ({
  inner: RING.TILE_R - RING.TILE_H / 2,
  outer: RING.TILE_R + RING.TILE_H / 2,
  radius: RING.TILE_R,
  span: RING.TILE_SPAN,
  ammoInner: RING.AMMO_OUTER - RING.AMMO_H,
  ammoOuter: RING.AMMO_OUTER,
  ammoSpan: RING.AMMO_SPAN,
});

/** 客户端槽位贴图（64 像素）里格子的尺寸：外边宽 42、内边宽 35、高 44 */
const TEX_OUTER_W = 42;
const TEX_INNER_W = 35;
const TEX_H = 44;

/**
 * 装备格里的两种记号（客户端 slotpassive / slotactive），坐标同 annularSector：
 * 被动时四角的斜角小块，开启和超载时内弧中间的梯形。
 */
export function tileMarks(shape: TileShape, scale = 1): { corners: string[]; tab: string } {
  const y = (px: number) => (px / TEX_H) * (shape.outer - shape.inner);
  /** 贴图里离中线 px 像素的点在半径 r 上的角度：贴图外宽内窄，同样的像素越靠内占的角度越大 */
  const x = (px: number, r: number) => {
    const at = (r - shape.inner) / (shape.outer - shape.inner);
    return (px / (TEX_INNER_W + (TEX_OUTER_W - TEX_INNER_W) * at)) * shape.span;
  };
  const p = (angle: number, r: number) => {
    const t = (angle * Math.PI) / 180;
    return `${(r * Math.sin(t) * scale).toFixed(3)} ${(-r * Math.cos(t) * scale).toFixed(3)}`;
  };
  const quad = (points: [number, number][]) => `M ${points.map(([a, r]) => p(a, r)).join(' L ')} Z`;
  const half = shape.span / 2;
  const corners = [-1, 1].flatMap((side) =>
    [
      { r: shape.outer - y(2.5), toward: -1 },
      { r: shape.inner + y(2.5), toward: 1 },
    ].map(({ r, toward }) => {
      const edge = side * (half - x(2.5, r));
      return quad([
        [edge, r],
        [edge - side * x(8, r), r],
        [edge - side * x(5, r), r + toward * y(3)],
        [edge, r + toward * y(3)],
      ]);
    }),
  );
  const base = shape.inner + y(1);
  const top = base + y(5);
  const tab = quad([
    [-x(11.5, base), base],
    [-x(7, top), top],
    [x(7, top), top],
    [x(11.5, base), base],
  ]);
  return { corners, tab };
}

/** 扇环路径：以 (0,0) 为圆心、正上方 0° 顺时针，角度 a0 → a1，半径 r0 → r1，坐标乘 scale */
export function annularSector(a0: number, a1: number, r0: number, r1: number, scale = 1): string {
  const p = (angle: number, r: number) => {
    const t = (angle * Math.PI) / 180;
    return `${(r * Math.sin(t) * scale).toFixed(3)} ${(-r * Math.cos(t) * scale).toFixed(3)}`;
  };
  const large = a1 - a0 > 180 ? 1 : 0;
  const R1 = (r1 * scale).toFixed(3);
  const R0 = (r0 * scale).toFixed(3);
  return `M ${p(a0, r1)} A ${R1} ${R1} 0 ${large} 1 ${p(a1, r1)} L ${p(a1, r0)} A ${R0} ${R0} 0 ${large} 0 ${p(a0, r0)} Z`;
}

/** 半径 r 上，大小 size、间隙 gap 的相邻元素角距 */
export const pitch = (size: number, gap: number, r: number): number => deg((size + gap) / r);

/** 每组第一格的角度（游戏截图） */
const FIRST = { high: -35, medium: 54, low: 142.65, rig: 307.5 } as const;
/** 改装件下面那段弧（子系统、模式）的中点 */
const LEFT_REST = 251.9;

/** 左象限 count 个元素中第 index 个的角度（从上往下） */
const leftRest = (index: number, count: number, step: number): number =>
  LEFT_REST + ((count - 1) / 2 - index) * step;

export interface RingSlotPlacement {
  /** 角度：正上方 0，顺时针 */
  angle: number;
  /** 中心半径（R = 1） */
  radius: number;
  /** 格子本身的旋转（装备格朝外；八角框和模式按钮不转） */
  turn: number;
  /** 图标相对格子的反向旋转 */
  iconTurn: number;
}

/** 某个槽位的位置；counts 是各类槽位的数量 */
export function placeSlot(
  rack: RingRack,
  index: number,
  counts: Partial<Record<RingRack, number>>,
): RingSlotPlacement {
  switch (rack) {
    case 'high':
    case 'medium':
    case 'low':
    case 'rig':
    case 'subsystem': {
      // 改装件和子系统与高中低槽一样，是环带上的扇形格；左象限逆时针排
      const angle =
        rack === 'subsystem'
          ? leftRest(index, counts.subsystem ?? 0, RING.SUB_PITCH)
          : FIRST[rack] + (rack === 'rig' ? -index : index) * RING.TILE_PITCH;
      return { angle, radius: RING.TILE_R, turn: angle, iconTurn: -angle };
    }
    case 'service': {
      const step = pitch(RING.SERVICE, RING.SERVICE_GAP, RING.SERVICE_R);
      const angle = 180 + (((counts.service ?? 0) - 1) / 2 - index) * step;
      return { angle, radius: RING.SERVICE_R, turn: 0, iconTurn: 0 };
    }
    case 'mode': {
      const step = pitch(RING.MODE_D, RING.MODE_GAP, RING.MODE_R);
      const angle = leftRest(index, counts.mode ?? 0, step);
      return { angle, radius: RING.MODE_R, turn: 0, iconTurn: 0 };
    }
  }
}

/** 极坐标 → 以圆心为原点、R = 1 的直角坐标（y 向下） */
export const polar = (angle: number, radius: number): { x: number; y: number } => {
  const rad = (angle * Math.PI) / 180;
  return { x: radius * Math.sin(rad), y: -radius * Math.cos(rad) };
};

export type GaugeKey = 'cpu' | 'power' | 'calibration';

/** 资源弧：from 是读数 0 的一端（从这里开始点亮），to 是满的一端 */
export function gaugeArc(key: GaugeKey): { from: number; to: number } {
  switch (key) {
    case 'power':
      return { from: 135, to: 90 };
    case 'cpu':
      return { from: 135, to: 180 };
    case 'calibration': {
      // 客户端刻度图上的角度（fittingbase_overlay），覆盖 3 个改装件位置
      return { from: 312.85, to: 282.47 };
    }
  }
}

/** 硬点：图标角度和第 i 个点的角度（炮台在左上、发射器在右上，点阵朝正上方排） */
export function hardpointLayout(kind: 'turret' | 'launcher'): {
  icon: number;
  dot: (i: number) => number;
} {
  const icon = kind === 'turret' ? -43.2 : 45.2;
  const toward = kind === 'turret' ? 1 : -1;
  return { icon, dot: (i: number) => icon + toward * (RING.HP_FIRST + i * RING.HP_PITCH) };
}

/** 每组槽位起点前的记号：对着黑圈的缺口，在环带里 */
const MARK_ANGLE = { high: -43, medium: 45, low: 135 } as const;
export const rackMarkPlacement = (
  rack: 'high' | 'medium' | 'low',
): { angle: number; radius: number } => ({ angle: MARK_ANGLE[rack], radius: RING.MARK_R });
