import { mayLower, type ModelQuality, slowQuality } from '@/shared/quality/quality';
import { savedQuality } from '@/shared/quality/savedQuality';
import type { SceneSettings } from './ModelScene';

/** 没动过设置时用的一档 */
const FIRST = 'high';
/** 3D 预览的画质，物品页和装配中间的船共用；和地图的分开记 */
export const previewQuality = savedQuality('model-preview-quality', FIRST);

/** 新开的画面用现在的画质；用户没选过时量画得慢不慢，慢就降一档 */
export const qualityOf = (): Pick<SceneSettings, 'quality' | 'onSlow'> => ({
  quality: previewQuality.value.items,
  onSlow: mayLower(previewQuality.value, FIRST)
    ? () => {
        // 量的时候可能自己选了
        if (mayLower(previewQuality.value, FIRST)) previewQuality.value = slowQuality(FIRST);
      }
    : undefined,
});

/** 体积云要多下载近 4 MB，画起来也重；手机上自己选了才要 */
export const wantsCloud = (): boolean => {
  const { items, chosen } = previewQuality.value;
  return items.extras && (chosen || !window.matchMedia?.('(pointer: coarse)').matches);
};

/** 预览里没有的两项：动作由飞行和姿势的面板管，信息牌只在地图上有 */
export const WITHOUT: readonly (keyof ModelQuality)[] = ['motion', 'boards'];
/** 和地图说法不同的几项，写的是文案的名字 */
export const NAMES = { detail: 'sharpness', particles: 'allParticles', extras: 'bloom' } as const;
