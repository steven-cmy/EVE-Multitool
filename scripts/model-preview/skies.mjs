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

/**
 * @param files 客户端资源清单里的路径
 * @param tables SDE 的 mapRegions 和 graphics
 */
export function buildSkies(files, { mapRegions, graphics }) {
  const scenes = new Map(
    graphics.flatMap(({ graphicID, graphicFile }) => {
      const id = /\/scene\/.*\/([^/]+?)(?:_cube)?\.red$/i.exec(graphicFile ?? '')?.[1];
      return id ? [[graphicID, id.toLowerCase()]] : [];
    }),
  );
  const names = new Map();
  for (const { nebulaID, name } of mapRegions) {
    const id = scenes.get(nebulaID);
    // 编号像 VR-01 的是任务和测试用的星域，排在有名字的后面
    if (id) names.set(id, [...(names.get(id) ?? []), name]);
  }
  const plain = (name) => /^[A-Z0-9]+-[A-Z0-9]+$/.test(name.en ?? '');
  const order = ['region', 'wormhole', 'abyssal', 'other'];
  return files
    .flatMap((path) => {
      const [, folder, id] = FILE.exec(path) ?? [];
      if (!id) return [];
      const known = names.get(id) ?? [];
      const proper = known.filter((name) => !plain(name));
      const kind = KINDS[folder] ?? 'other';
      return [
        {
          path,
          kind: kind === 'region' && known.length === 0 ? 'other' : kind,
          names:
            kind === 'wormhole'
              ? [{ en: WORMHOLE(id) }]
              : proper.length
                ? proper
                : known.slice(0, 1),
          id,
        },
      ];
    })
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || (a.id < b.id ? -1 : 1));
}
