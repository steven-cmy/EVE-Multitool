import { backendBaseConfig, iconServiceBase } from '@/core/runtimeConfig';

/** 图标服务的地址；没有单独配置时用后端自带的那一个。都没有时为空 */
export const iconBase = (): string => {
  const backend = backendBaseConfig();
  return iconServiceBase() || (backend && `${backend}/v1/icons`);
};

/**
 * 试着加载一张图。用脱离页面的 Image，而不是页面里的 `<img>`：后者失败时会被换成官方图片
 * （core/images/eis.ts），看不出服务是否真的画出来了。也不用 fetch，图标域名只在 CSP 的 img-src 里。
 */
export const loadImage = (url: string): Promise<boolean> =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = url;
  });

/** full：支持自由组合；classic：旧版服务，只认原有链接；offline：连不上 */
export type ServiceSupport = 'full' | 'classic' | 'offline';

export async function probeService(base: string, load = loadImage): Promise<ServiceSupport> {
  if (await load(`${base}/compose/32.png?background=bpo`)) return 'full';
  return (await load(`${base}/34_32.png`)) ? 'classic' : 'offline';
}
