import type { InjectionKey } from 'vue';

/** 为 true 时，其下的 TypeLabel 在物品名后面显示 typeID 角标（物品详情页用） */
export const SHOW_TYPE_ID: InjectionKey<boolean> = Symbol('show-type-id');
