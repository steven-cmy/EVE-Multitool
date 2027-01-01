/** 游戏里单独摆过朝向的空间站和星门（纯函数）。数据由 scripts/build-map-facings.mjs 从客户端取 */
import { type Turn, turnOf } from '@/shared/orbit/turn';
import file from '../data/facings.json';

const facings: Readonly<Record<string, readonly number[]>> = file.facings;

/** 这座空间站或星门在游戏里转了多少；没有单独写的是 undefined */
export function facingOf(id: number): Turn | undefined {
  const [yaw, pitch, roll] = facings[id] ?? [];
  return yaw === undefined ? undefined : turnOf(yaw, pitch!, roll!);
}
