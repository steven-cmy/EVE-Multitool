/** 要不要在后台先下载模型：省流量、网慢、画不了模型的不下 */
let drawable: boolean | undefined;
const canDraw = (): boolean => {
  if (drawable === undefined) {
    const context = document.createElement('canvas').getContext('webgl2');
    drawable = !!context;
    context?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return drawable;
};

interface Connection {
  saveData?: boolean;
  effectiveType?: string;
}

export function preloadAllowed(): boolean {
  // 有的浏览器没有这一项，照常下载
  const { connection } = navigator as Navigator & { connection?: Connection };
  if (connection?.saveData) return false;
  if (['slow-2g', '2g', '3g'].includes(connection?.effectiveType ?? '')) return false;
  return canDraw();
}
