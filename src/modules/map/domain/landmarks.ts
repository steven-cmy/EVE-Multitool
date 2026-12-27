/** 地标（黑洞、星云、古迹等）和星域简介，来自 SDE 和客户端（scripts/landmarks.mjs）。地标不是星系，不能进路线 */
import { UNITS_PER_LIGHT_YEAR } from '@/core/sde/distance';
import { pickLocale, pickText } from '@/core/sde/locale';
import type { Localized } from '@/core/sde/types';

export interface Landmark {
  id: number;
  name: string;
  /** 简介，EVE 标记文字 */
  text: string;
  /** 光年 */
  position: readonly [number, number, number];
  /** 二维布局里的位置：来自客户端，生成索引时没取到的按附近的星系推算 */
  flat: readonly [number, number];
  /** 和某个星系或星座同名：简介也是它的 */
  systemID?: number;
  constellationID?: number;
  /** 二维位置是推算的 */
  estimated: boolean;
}

type Row = [
  id: number,
  x: number,
  y: number,
  z: number,
  flatX: number,
  flatY: number,
  name: Localized,
  text: Localized,
  systemID: number,
  constellationID: number,
  estimated: number,
];

const once = <T>(name: string) => {
  let file: Promise<T> | undefined;
  return (): Promise<T> =>
    (file ??= fetch(`${import.meta.env.BASE_URL}sde/${name}`)
      .then((response) => {
        if (!response.ok) throw new Error(`SDE ${name} missing, run npm run sde:index`);
        return response.json() as Promise<T>;
      })
      .catch((error) => {
        file = undefined;
        throw error;
      }));
};
const landmarkFile = once<{ landmarks: Row[] }>('map-landmarks.json');
const regionFile = once<{ regions: [number, Localized][] }>('region-descriptions.json');

/** 名称和简介可以用不同的语言（见 LanguageStore 的 getNameLang） */
export async function loadLandmarks(nameLang: string, textLang: string): Promise<Landmark[]> {
  const unit = 1 / UNITS_PER_LIGHT_YEAR;
  return (await landmarkFile()).landmarks.map(
    ([id, x, y, z, u, v, name, text, systemID, constellationID, estimated]) => ({
      id,
      name: pickLocale(name, nameLang),
      text: pickText(text, textLang),
      position: [x * unit, y * unit, z * unit],
      flat: [u * unit, v * unit],
      systemID: systemID || undefined,
      constellationID: constellationID || undefined,
      estimated: !!estimated,
    }),
  );
}

export async function loadRegionDescription(id: number, lang: string): Promise<string> {
  const row = (await regionFile()).regions.find(([regionID]) => regionID === id);
  return pickText(row?.[1], lang);
}
