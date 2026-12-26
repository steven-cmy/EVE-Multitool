/**
 * 小行星带的矿石（public/sde/map-ore.json 和 belt-ores.json，由 `npm run sde:index` 从游戏客户端读出来）。
 * 是客户端里的固定配置，不是当前剩余量；不含信号、异常、冰带和卫星矿。
 * 每条带的那份较大（约 440 KB），第一次选中小行星带时才下载。
 */

/** 小行星带里有的矿石：[分组 ID, 代表这一组的基础矿石 typeID]，从高安到零安 */
export const ORES = {
  veldspar: [462, 1230],
  scordite: [460, 1228],
  pyroxeres: [459, 1224],
  plagioclase: [458, 18],
  omber: [469, 1227],
  kernite: [457, 20],
  jaspet: [456, 1226],
  hemorphite: [455, 1231],
  hedbergite: [454, 21],
  bistot: [451, 1223],
  arkonor: [450, 22],
  mercoxit: [468, 11396],
} as const satisfies Record<string, readonly [group: number, type: number]>;
export type OreKey = keyof typeof ORES;
export const ORE_KEYS = Object.keys(ORES) as OreKey[];

/** ID → 数量；星系的按矿石分组，小行星带的按具体矿石 */
export type OreCounts = ReadonlyMap<number, number>;

/** 文件里一行：[星系或小行星带 ID, 矿石 ID, 数量, 矿石 ID, 数量, …] */
export function parseOres(client: number, rows: readonly (readonly number[])[]) {
  // 生成索引时没有读到客户端文件：不能当成“都没有矿石”
  if (!client) throw new Error('ore data unavailable');
  return new Map<number, OreCounts>(
    rows.map(([id, ...pairs]) => {
      const counts = new Map<number, number>();
      for (let i = 0; i + 1 < pairs.length; i += 2) counts.set(pairs[i]!, pairs[i + 1]!);
      return [id!, counts];
    }),
  );
}

/** 只下载一次；失败不缓存，下次再试 */
const once = (file: string, field: 'systems' | 'belts') => {
  let task: Promise<Map<number, OreCounts>> | undefined;
  return () =>
    (task ??= (async () => {
      const response = await fetch(`${import.meta.env.BASE_URL}sde/${file}`);
      if (!response.ok) throw new Error(`${file} missing, run npm run sde:index`);
      const data = await response.json();
      return parseOres(data.client, data[field]);
    })().catch((error) => {
      task = undefined;
      throw error;
    }));
};

/** 星系 → 矿石分组 → 小行星数 */
export const loadSystemOres = once('map-ore.json', 'systems');
/** 小行星带 → 具体矿石（含 II、III 级）→ 小行星数 */
export const loadBeltOres = once('belt-ores.json', 'belts');
