/** 在星图里打开一个星系。虫洞没有二维位置（flat 为空），只在 3D 里有 */
export const starMapOf = (system: number, flat?: unknown) => ({
  name: 'map',
  query: { system, ...(flat ? {} : { view: '3d' }) },
});
