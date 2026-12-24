import type { InjectionKey } from 'vue';

/** 蓝图图标分两种：原版 bp、拷贝 bpc；其他物品是 icon */
export type TypeVariation = 'icon' | 'bp' | 'bpc';

/** 页面知道哪些蓝图是拷贝时提供；里面的 TypeImage、TypeLabel 没写明用哪种时按它来 */
export const BLUEPRINT_ICON: InjectionKey<(typeID: number) => TypeVariation | undefined> = Symbol('blueprint-icon');
