/** 星门牌子上的图：安全等级、击毁、交通、战争，和势力的标志、竖旗。打包脚本和地图共用 */

/** 势力 → 标志的名字和竖旗；没有竖旗的只写标志 */
export const FACTION_SIGNS = {
  500001: { logo: 'caldari', banner: 'caldari/caldari_banner_base' },
  500002: { logo: 'minmatar', banner: 'minmatar/minmatar_banner_base' },
  500003: { logo: 'amarr', banner: 'amarr/amarr_banner_base_g' },
  500004: { logo: 'gallente', banner: 'gallente/gallente_banner_base' },
  500005: { logo: 'jovian_directorate' },
  500006: { logo: 'concord' },
  500007: { logo: 'ammatar_consulate', banner: 'amarr/amarr_banner_ammatar_g' },
  500008: { logo: 'khanid_kingdom', banner: 'amarr/amarr_banner_khanid_g' },
  500009: { logo: 'the_syndicate', banner: 'gallente/gallente_banner_syndicate' },
  500010: { logo: 'guristas', banner: 'caldari/caldari_banner_guristas' },
  500011: { logo: 'angel_cartel', banner: 'angel/angel_banner_base' },
  500012: { logo: 'blood_raiders', banner: 'amarr/amarr_banner_bloodraider' },
  500014: { logo: 'ore', banner: 'ore/ore_banner_base' },
  500015: { logo: 'thukker_mix', banner: 'minmatar/minmatar_banner_thukker' },
  500016: { logo: 'soe' },
  500017: { logo: 'soct' },
  500018: { logo: 'mordus_legion' },
  500019: { logo: 'sansha', banner: 'sansha/sanshas_banner_base' },
  500020: { logo: 'serpentis', banner: 'gallente/gallente_banner_serpentis' },
  500026: { logo: 'triglavian' },
  500027: { logo: 'edencom' },
  500029: { logo: 'deathless' },
};
export const bannerPath = (name) => `res:/texture/sprite/banners/${name}.dds`;

const ICONS = 'res:/ui/texture/classes/gatenotifications';
/** 客户端 `gatenotifications` 里用到的图标 */
export const GATE_SIGNS = [
  ...Array.from({ length: 11 }, (_, i) => `systemsecurity_${Math.floor(i / 10)}_${i % 10}`),
  'travelwarning3',
  'shipdeaths_low',
  'shipdeaths_mid',
  'shipdeaths_high',
  'trafficlevels_low',
  'trafficlevels_average',
  'trafficlevels_high',
  'ongoingincursion',
  'factional_warfare',
  'factional_warfare_warning',
  'systemcontrol_contested',
  'systemcontrol_contested_warning',
].map((name) => `stargate_${name}`);

/** 全部要打包的图：名字 → 客户端里的文件，前面的优先 */
export const SIGN_FILES = {
  ...Object.fromEntries(GATE_SIGNS.map((name) => [name, [`${ICONS}/${name}.dds`]])),
  ...Object.fromEntries(
    Object.values(FACTION_SIGNS).map(({ logo }) => [
      logo,
      ['_logo_256_w_letters_256px', '_logo_256px', '_logo_264px'].map(
        (end) => `res:/ui/texture/eveicon/faction_logos/${logo}${end}.png`,
      ),
    ]),
  ),
};

/** 长条太宽，最宽用这么多像素的一级 */
const WIDEST = 512;
/** 比这还小的是一张空图：空图最大 623 字节，最小的真标志 749 字节 */
const BLANK = 700;

/** 没有压缩的 32 位 DDS（B、G、R、A）→ R、G、B、A */
function pixelsOf(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const int = (at) => data.getUint32(at, true);
  if (int(84) !== 0 || int(88) !== 32 || int(92) !== 0xff0000) {
    throw new Error('not a plain 32-bit texture');
  }
  let [width, height, offset] = [int(16), int(12), 128];
  while (width > WIDEST) {
    offset += width * height * 4;
    [width, height] = [width >> 1, height >> 1];
  }
  const body = bytes.slice(offset, offset + width * height * 4);
  if (body.length !== width * height * 4) throw new Error('texture is cut short');
  for (let i = 0; i < body.length; i += 4) [body[i], body[i + 2]] = [body[i + 2], body[i]];
  return { body, width, height };
}

/**
 * @param files 见 `SIGN_FILES`
 * @returns 都是空图或者都没有时是 undefined
 */
export async function packSign(files, read) {
  for (const file of files) {
    const bytes = await read(file);
    if (!bytes || bytes.length < BLANK) continue;
    if (file.endsWith('.png')) return { body: bytes, kind: 'png' };
    return { ...pixelsOf(bytes), kind: 'raw' };
  }
  return undefined;
}
