/**
 * 装配圆环的几何规则（对照游戏装配窗口、 Loki / Hecate 截图总结）。
 *
 * 所有长度以圆环外沿半径 R 为 1，角度从正上方起算、顺时针（度）。
 *
 * 1. 圆分四个象限，中轴分别是 0°（上，高槽）、90°（右，中槽）、180°（下，低槽）、270°（左）。
 *    每个象限有 8 个位置，关于中轴对称；相邻位置的角距 = (格宽 + 间隙) / 槽位半径。
 *    装备格是环带上的一段扇环：内外两条边是以圆心为中心的同心圆弧，两条侧边沿半径方向；
 *    每格占满一个角距，只在相邻格之间留一条很窄的缝（TILE_SEAM），所以格子紧密排列。
 *    装备从象限的逆时针一端开始按顺时针排：高槽左→右、中槽上→下、低槽右→左。
 *    装备少于 8 个时不补空格，只画舰船实际有的槽位数。
 * 2. 左象限从上往下（逆时针）排：先是改装件，用和装备相同的角距；
 *    改装件之后剩下的那段弧，子系统（T3 巡洋，4 个）或模式（T3 驱逐，3 个）以弧的中点为中心排开，
 *    角距按它们自己的大小加间隙计算。
 *    建筑的服务槽（最多 8 个）左象限放不下，单独排在环带内侧、圆盘下半部的一段弧上，从左到右。
 * 3. 径向：全息圆盘（舰船渲染图）铺满整个圆，外圈盖一条半透明的槽位轨道（环带），
 *    环带外面是资源刻度和外沿线。格子要完整落在环带里：
 *    - 外侧：弹药小格也是同心圆弧，外弧半径 = AMMO_OUTER；往里依次是间隙、格子外弧；
 *    - 内侧：格子内弧半径 = 外弧 − 格高；环带内沿 = 格子内弧再往里留 BAND_MARGIN。
 *    改装件 / 子系统 / 模式的中心半径 = 轨道外沿 − 边距 − 自身大小/2。
 * 4. 装备格的“上”永远朝外（弹药小格在外侧，开启标记在内侧），只有底板旋转，图标始终正立。
 *    装备图标比格子大（边长 = 格宽 × TILE_ICON_SCALE），以格子中心为中心叠在格子上，可以超出格子边界；
 *    弹药图标在格子上放不下，放到内圈：贴着格子内弧往里留 CHARGE_GAP，沿半径方向对着格子中心。
 * 5. 最外面一圈（OUTER_IN → OUTER_OUT）放资源弧和硬点：
 *    - 电网 + CPU 共用右下象限（90° → 180°），在对角线 135° 分开：电网在上半段、CPU 在下半段，
 *      都从 135° 往两头点亮；
 *    - 校准值弧覆盖左上的改装件所在角度（第一个到最后一个改装件位置各再外扩半个角距），从上往下点亮；
 *    - 炮台 / 发射器硬点：图标放在左上 / 右上对角线（−45° / 45°），点阵从图标往正上方排，
 *      第一个点离图标（图标半宽 + 间隙 + 点半径），之后按（点直径 + 间隙）的角距排开；
 *      点和图标在最外圈靠外（半径 HP_R），和下面的弹药小格隔开，已用的点实心，空的点空心。
 */

export type RingRack = 'high' | 'medium' | 'low' | 'rig' | 'subsystem' | 'mode' | 'service';

export const RING = {
  /** 环带内沿比格子内沿再往里留的距离 */
  BAND_MARGIN: 0.012,
  /** 槽位轨道外沿 = 环底贴图里半透明环的外沿（232 像素为 1 时的 214）；外面的实心黑圈放资源弧和硬点 */
  TRACK_OUTER: 0.922,
  /** 每个象限的位置数 */
  QUADRANT_SLOTS: 8,
  /** 装备格：切向宽、径向高、相邻格的间隙 */
  TILE_W: 0.133,
  TILE_H: 0.143,
  TILE_GAP: 0.019,
  /** 装备图标边长相对格宽的倍数（游戏里图标比格子大、叠在格子上） */
  TILE_ICON_SCALE: 1.2,
  /** 内圈弹药图标边长、到格子内弧的间隙 */
  CHARGE: 0.058,
  CHARGE_GAP: 0.008,
  /** 相邻两格之间实际留的缝（在格子中线半径上量） */
  TILE_SEAM: 0.008,
  /** 弹药小格：高度、到格子外沿的间隙、外弧半径（按游戏截图量的，正好压在黑圈内沿上） */
  AMMO_H: 0.014,
  AMMO_GAP: 0.012,
  AMMO_OUTER: 0.925,
  /** 相邻子系统格之间的间隙（比其他槽位宽） */
  SUB_GAP: 0.052,
  /** 模式按钮所在一圈：按 FRAME 大小算离轨道外沿的位置 */
  FRAME: 0.135,
  FRAME_MARGIN: 0.02,
  /** 建筑服务槽的八角框边长、间隙、中心半径 */
  SERVICE: 0.13,
  SERVICE_GAP: 0.03,
  SERVICE_R: 0.63,
  /** 建筑量子核心槽的中心半径（正下方，服务槽里侧） */
  CORE_R: 0.42,
  /** 模式按钮直径和间隙 */
  MODE_D: 0.085,
  MODE_GAP: 0.06,
  /** 最外圈：资源弧和硬点所在的环 */
  OUTER_IN: 0.955,
  OUTER_OUT: 1,
  /** 资源弧刻度的角距（度），每 10 个一根长刻度；和客户端 fittingbase_overlay 一致 */
  TICK_PITCH: 1.125,
  /** 硬点图标大小、点直径、点之间的间隙、图标到第一个点的间隙 */
  HP_R: 0.96,
  HP_ICON: 0.046,
  HP_DOT: 0.03,
  HP_GAP: 0.021,
  HP_ICON_GAP: 0.045,
} as const;

const deg = (rad: number): number => (rad * 180) / Math.PI;

/** 弹药小格条的宽度（格宽两边各收 4%） */
export const AMMO_W_RATIO = 0.92;

export interface TileShape {
  /** 格子内外弧半径、中线半径 */
  inner: number;
  outer: number;
  radius: number;
  /** 角距、一个格子占的角度（度） */
  pitch: number;
  span: number;
  /** 弹药小格的内外弧半径和占的角度（度） */
  ammoInner: number;
  ammoOuter: number;
  ammoSpan: number;
}

/** 装备格形状（扇环）：从轨道外沿往里依次是弹药小格、间隙、格子 */
export const tileShape = (): TileShape => {
  const ammoOuter = RING.AMMO_OUTER;
  const ammoInner = ammoOuter - RING.AMMO_H;
  const outer = ammoInner - RING.AMMO_GAP;
  const inner = outer - RING.TILE_H;
  const radius = (outer + inner) / 2;
  const step = deg((RING.TILE_W + RING.TILE_GAP) / radius);
  const span = step - deg(RING.TILE_SEAM / radius);
  return {
    inner,
    outer,
    radius,
    pitch: step,
    span,
    ammoInner,
    ammoOuter,
    ammoSpan: span * AMMO_W_RATIO,
  };
};

/** 装备图标边长 */
export const tileIconSize = (): number => RING.TILE_W * RING.TILE_ICON_SCALE;

/** 内圈弹药图标：边长和中心半径（格子内弧往里留 CHARGE_GAP） */
export const chargePlacement = (): { size: number; radius: number } => ({
  size: RING.CHARGE,
  radius: tileShape().inner - RING.CHARGE_GAP - RING.CHARGE / 2,
});

/** 装备格中线半径 */
export const tileRadius = (): number => tileShape().radius;

/** 环带内沿：格子内弧再往里 BAND_MARGIN */
export const bandInner = (): number => tileShape().inner - RING.BAND_MARGIN;

/** 客户端槽位贴图（64 像素，格子本身宽 42、高 44）上的尺寸，按格子比例换算 */
const TEX_W = 42;
const TEX_H = 44;

/**
 * 装备格里的两种记号（客户端 slotpassive / slotactive），坐标同 annularSector：
 * 被动时四角的斜角小块，开启和超载时内弧中间的梯形。
 */
export function tileMarks(shape: TileShape, scale = 1): { corners: string[]; tab: string } {
  const x = (px: number) => (px / TEX_W) * shape.span;
  const y = (px: number) => (px / TEX_H) * (shape.outer - shape.inner);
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
      const edge = side * (half - x(2.5));
      return quad([
        [edge, r],
        [edge - side * x(8), r],
        [edge - side * x(5), r + toward * y(3)],
        [edge, r + toward * y(3)],
      ]);
    }),
  );
  const base = shape.inner + y(1);
  const tab = quad([
    [-x(11.5), base],
    [-x(7), base + y(5)],
    [x(7), base + y(5)],
    [x(11.5), base],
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

/** 改装件 / 子系统 / 模式中心半径 */
export const frameRadius = (): number => RING.TRACK_OUTER - RING.FRAME_MARGIN - RING.FRAME / 2;

/** 半径 r 上，大小 size、间隙 gap 的相邻元素角距 */
export const pitch = (size: number, gap: number, r: number): number => deg((size + gap) / r);

/** 装备格的角距（左象限的改装件也用它） */
export const tilePitch = (): number => tileShape().pitch;

const AXIS: Record<'high' | 'medium' | 'low' | 'left', number> = {
  high: 0,
  medium: 90,
  low: 180,
  left: 270,
};

/** 象限中第 position 个位置的角度（顺时针方向编号，0 是逆时针一端） */
const quadrantPosition = (axis: number, position: number): number =>
  axis + (position - (RING.QUADRANT_SLOTS - 1) / 2) * tilePitch();

/** 左象限从上往下第 position 个位置的角度 */
const leftPosition = (position: number): number =>
  AXIS.left + ((RING.QUADRANT_SLOTS - 1) / 2 - position) * tilePitch();

/** 改装件之后剩余弧段里，count 个元素中第 index 个的角度（从上往下） */
const leftRemainder = (index: number, count: number, rigCount: number, step: number): number => {
  const center = (leftPosition(rigCount) + leftPosition(RING.QUADRANT_SLOTS - 1)) / 2;
  return center + ((count - 1) / 2 - index) * step;
};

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
  const rigCount = counts.rig ?? 0;
  switch (rack) {
    case 'high':
    case 'medium':
    case 'low': {
      const axis = AXIS[rack];
      const angle = quadrantPosition(axis, index);
      return { angle, radius: tileRadius(), turn: angle, iconTurn: -angle };
    }
    case 'rig':
    case 'subsystem': {
      // 改装件和子系统与高中低槽一样，是环带上的扇形格
      const angle =
        rack === 'rig'
          ? leftPosition(index)
          : leftRemainder(
              index,
              counts.subsystem ?? 0,
              rigCount,
              pitch(RING.TILE_W, RING.SUB_GAP, tileRadius()),
            );
      return { angle, radius: tileRadius(), turn: angle, iconTurn: -angle };
    }
    case 'service': {
      const step = pitch(RING.SERVICE, RING.SERVICE_GAP, RING.SERVICE_R);
      const angle = AXIS.low + (((counts.service ?? 0) - 1) / 2 - index) * step;
      return { angle, radius: RING.SERVICE_R, turn: 0, iconTurn: 0 };
    }
    case 'mode': {
      const step = pitch(RING.MODE_D, RING.MODE_GAP, frameRadius());
      const angle = leftRemainder(index, counts.mode ?? 0, rigCount, step);
      return { angle, radius: frameRadius(), turn: 0, iconTurn: 0 };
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
      return { from: (AXIS.medium + AXIS.low) / 2, to: AXIS.medium };
    case 'cpu':
      return { from: (AXIS.medium + AXIS.low) / 2, to: AXIS.low };
    case 'calibration': {
      // 客户端刻度图上的角度（fittingbase_overlay），覆盖 3 个改装件位置
      return { from: 312.85, to: 282.47 };
    }
  }
}

/** 硬点所在半径：点贴着最外圈外沿，避开下面高槽的弹药小格 */
export const hardpointRadius = (): number => RING.HP_R;

/** 硬点：图标角度和第 i 个点的角度（炮台在左上、发射器在右上，点阵朝正上方排） */
export function hardpointLayout(kind: 'turret' | 'launcher'): {
  icon: number;
  dot: (i: number) => number;
} {
  const r = hardpointRadius();
  const icon = kind === 'turret' ? -45 : 45;
  const toward = kind === 'turret' ? 1 : -1;
  const first = deg((RING.HP_ICON / 2 + RING.HP_ICON_GAP + RING.HP_DOT / 2) / r);
  const step = pitch(RING.HP_DOT, RING.HP_GAP, r);
  return { icon, dot: (i: number) => icon + toward * (first + i * step) };
}

/** 游戏里每组槽位起点前的记号：和槽位同一条环带，在第一格前面一点 */
export const RACK_MARK_SLOT = -0.7;
/** 记号所在半径（游戏截图） */
const RACK_MARK_R = 0.842;
export const rackMarkPlacement = (
  rack: 'high' | 'medium' | 'low',
): { angle: number; radius: number } => ({
  angle: quadrantPosition(AXIS[rack], RACK_MARK_SLOT),
  radius: RACK_MARK_R,
});
