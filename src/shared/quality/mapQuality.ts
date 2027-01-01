import { savedQuality } from './savedQuality';

/** 星系内地图和副本地图上模型的画质，两边用同一份 */
export const mapQuality = savedQuality('map.local.quality', 'medium');
