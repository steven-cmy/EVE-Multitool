import { bracketUrl, type BracketIconName } from '@/shared/ui/brackets/icons';
import type { Kind } from '../domain/data';

interface Look {
  icon: BracketIconName;
  color: string;
}
/** 怪没有自己的图片时用的 */
export const RAT_LOOK: Look = { icon: 'npccruiser_16', color: '#ff5a4f' };
/** 各类东西用总览里的哪个图标、什么颜色 */
export const KIND_LOOK: Record<Kind, Look> = {
  gate: { icon: 'warpgate', color: '#4fd1ff' },
  sentry: { icon: 'destructiblesentry', color: '#ff9f43' },
  box: { icon: 'containercargo', color: '#7dff9a' },
  boss: { icon: 'spawncontainer', color: '#ffe066' },
  spawn: RAT_LOOK,
  beacon: { icon: 'beacon', color: '#c9b8ff' },
  ore: { icon: 'asteroidmedium', color: '#c8a26a' },
  structure: { icon: 'largecollidablestructure', color: '#9aa7ba' },
  scenery: { icon: 'largecollidablestructure', color: '#77839a' },
  cloud: { icon: 'harvestablecloud', color: '#6f86a8' },
  unseen: { icon: 'entity', color: '#8d97a8' },
};
export const LANDING_COLOR = '#62e08a';

/** 染好颜色的图标：和颜色相乘，保留原来的明暗 */
async function tint({ icon, color }: Look): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = bracketUrl(icon);
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0);
  context.globalCompositeOperation = 'multiply';
  context.fillStyle = color;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.globalCompositeOperation = 'destination-in';
  context.drawImage(image, 0, 0);
  return canvas;
}

let tinted: Promise<ReadonlyMap<Kind, HTMLCanvasElement>> | undefined;
/** 全站只染一次；读不到时不缓存 */
export const kindIcons = (): Promise<ReadonlyMap<Kind, HTMLCanvasElement>> => {
  tinted ??= Promise.all(
    Object.entries(KIND_LOOK).map(
      async ([kind, look]) => [kind as Kind, await tint(look)] as const,
    ),
  )
    .then((rows) => new Map(rows))
    .catch((error) => {
      tinted = undefined;
      throw error;
    });
  return tinted;
};
