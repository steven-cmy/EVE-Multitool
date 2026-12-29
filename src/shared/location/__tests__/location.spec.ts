// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import i18n from '@/core/i18n';
import EntityLink from '@/shared/entity/EntityLink.vue';
import LocationLink from '../LocationLink.vue';
import { locationMenu, placeDestination, placeRoute, starMapRoute } from '../locationMenu';

const JITA = 30000142;
const STATION = 60003760;
const STRUCTURE = 1_040_000_000_001;
const page = { template: '<div />' };
const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', component: page },
    { path: '/map/:inside(\\d+)?', name: 'map', component: page },
    { path: '/intel/:id', name: 'intel', component: page },
    { path: '/intel/corporation/:id', name: 'intel-corporation', component: page },
  ],
});
const global = { plugins: [i18n, router] };

beforeEach(() => {
  setActivePinia(createPinia());
  locationMenu.value = undefined;
});

describe('地点', () => {
  it('空间站打开地图里的对应实体，玩家建筑打开星系', () => {
    expect(placeRoute({ systemId: JITA, locationId: STATION })?.query).toEqual({
      select: String(STATION),
    });
    expect(placeRoute({ systemId: JITA, locationId: STRUCTURE })).toEqual({
      name: 'map',
      params: { inside: JITA },
    });
    expect(placeRoute({ locationId: STRUCTURE })).toBeUndefined();
  });

  it('星图：选中星系，虫洞用 3D，深渊没有链接', () => {
    expect(starMapRoute(JITA)).toEqual({ name: 'map', query: { system: String(JITA) } });
    expect(starMapRoute(31000005)?.query).toEqual({ system: '31000005', view: '3d' });
    expect(starMapRoute(32000001)).toBeUndefined();
  });

  it('目的地：空间站和建筑发自己的 ID，建筑备用星系，天体只发星系', () => {
    expect(placeDestination({ systemId: JITA, locationId: STATION })).toEqual({ target: STATION });
    expect(placeDestination({ systemId: JITA, locationId: STRUCTURE })).toEqual({
      target: STRUCTURE,
      fallback: JITA,
    });
    expect(placeDestination({ systemId: JITA, locationId: 40009082 })).toEqual({ target: JITA });
    expect(placeDestination({})).toBeUndefined();
  });

  it('右键打开全站共用的菜单', async () => {
    const link = mount(LocationLink, {
      props: { name: 'Jita 4-4', systemId: JITA, locationId: STATION },
      global,
    });
    expect(link.attributes('href')).toBe(`/map/${JITA}?select=${STATION}`);
    await link.trigger('contextmenu', { clientX: 5, clientY: 6 });
    expect(locationMenu.value).toEqual({
      name: 'Jita 4-4',
      systemId: JITA,
      locationId: STATION,
      x: 5,
      y: 6,
    });
  });
});

describe('EntityLink', () => {
  it('玩家和军团链接到情报，势力只显示名字，没查到名字显示 ID', () => {
    const link = mount(EntityLink, {
      props: { kind: 'corporation', id: 98000001, name: 'Corp' },
      global,
    });
    expect(link.attributes('href')).toBe('/intel/corporation/98000001');
    expect(link.text()).toBe('Corp');
    expect(mount(EntityLink, { props: { kind: 'character', id: 9 }, global }).text()).toBe('9');
    expect(
      mount(EntityLink, { props: { kind: 'faction', id: 9, name: 'F' }, global })
        .find('a')
        .exists(),
    ).toBe(false);
  });
});
