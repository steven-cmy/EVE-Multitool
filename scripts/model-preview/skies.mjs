/**
 * 客户端里所有的天空盒。星云是按星域分的（SDE mapRegions 的 nebulaID），名称就用星域的官方名；
 * 没有星域在用的，只有文件名。
 */
const FILE =
  /^res:\/dx9\/scene\/(universe|wormholes|abyssal|event)\/([^/]+?)(?:_cube)?_lowdetail\.dds$/;
const KINDS = { universe: 'region', wormholes: 'wormhole', abyssal: 'abyssal' };
/** 虫洞空间的星域没有正式名称，用等级；Thera 是 12 */
const WORMHOLE = (id) => {
  const level = Number(/(\d+)$/.exec(id)?.[1]);
  return level > 0 ? `C${level}` : 'Thera';
};

/** 放天空盒的目录 */
export const SKY_FOLDERS = ['universe', 'wormholes', 'abyssal', 'event'].map(
  (name) => `res:/dx9/scene/${name}`,
);

/** 编号像 VR-01 的是任务和测试用的星域，排在有名字的后面 */
const plain = (name) => /^[A-Z0-9]+-[A-Z0-9]+$/.test(name.en ?? '');

/**
 * 每张星云给哪些星域用。
 * @returns 文件名 → 星域名称
 */
export function skyNames({ mapRegions, graphics }) {
  const scenes = new Map(
    graphics.flatMap(({ graphicID, graphicFile }) => {
      const id = /\/scene\/.*\/([^/]+?)(?:_cube)?\.red$/i.exec(graphicFile ?? '')?.[1];
      return id ? [[graphicID, id.toLowerCase()]] : [];
    }),
  );
  const names = new Map();
  for (const { nebulaID, name } of mapRegions) {
    const id = scenes.get(nebulaID);
    if (id) names.set(id, [...(names.get(id) ?? []), name]);
  }
  return Object.fromEntries(
    [...names].map(([id, known]) => {
      const proper = known.filter((name) => !plain(name));
      return [id, proper.length ? proper : known.slice(0, 1)];
    }),
  );
}

/**
 * @param files 天空盒目录里的文件
 * @param names `skyNames` 的结果
 */
export function buildSkies(files, names) {
  const order = ['region', 'wormhole', 'abyssal', 'other'];
  return files
    .flatMap((path) => {
      const [, folder, id] = FILE.exec(path) ?? [];
      if (!id) return [];
      const known = names[id] ?? [];
      const kind = KINDS[folder] ?? 'other';
      return [
        {
          path,
          kind: kind === 'region' && known.length === 0 ? 'other' : kind,
          names: kind === 'wormhole' ? [{ en: WORMHOLE(id) }] : known,
          id,
        },
      ];
    })
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.id < b.id ? -1 : 1));
}
