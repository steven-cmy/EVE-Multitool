import type { InjectionKey } from 'vue';

/** 详情页里提供 true：其中的 TypeLabel 在未发布物品的名字后加划线眼睛 */
export const SHOW_UNPUBLISHED: InjectionKey<boolean> = Symbol('show-unpublished');
