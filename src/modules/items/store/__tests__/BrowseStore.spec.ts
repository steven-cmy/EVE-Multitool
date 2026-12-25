// @vitest-environment jsdom
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { useBrowseStore } from '../BrowseStore';

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

describe('显示未发布的物品和属性', () => {
  it('默认关，选择记在本机', () => {
    const store = useBrowseStore();
    expect(store.showUnpublished).toBe(false);
    store.chooseShowUnpublished(true);

    setActivePinia(createPinia());
    expect(useBrowseStore().showUnpublished).toBe(true);
  });
});
