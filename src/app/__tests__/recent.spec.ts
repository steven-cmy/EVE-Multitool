// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { recentTools, recordRecent } from '@/app/recent';
import { groups, tools, toolsIn } from '@/app/registry';

const routes = () => recentTools().map((tool) => tool.route);

beforeEach(() => localStorage.clear());

describe('最近使用', () => {
  it('新的在前，不重复，最多四个', () => {
    for (const name of ['market', 'fitting', 'rdf', 'epoch', 'market', 'mining']) {
      recordRecent(name);
    }
    expect(routes()).toEqual(['mining', 'market', 'epoch', 'rdf']);
  });

  it('子页面记到所属工具，首页等不记录', () => {
    recordRecent('types-showinfo');
    recordRecent('home');
    recordRecent(undefined);
    expect(routes()).toEqual(['market']);
  });

  it('存储内容损坏或工具已下线时不报错', () => {
    localStorage.setItem('recent-tools', '{oops');
    expect(routes()).toEqual([]);
    localStorage.setItem('recent-tools', '["removed","rdf"]');
    expect(routes()).toEqual(['rdf']);
  });
});

describe('分组', () => {
  it('首页分区覆盖全部工具', () => {
    expect(groups.flatMap((group) => toolsIn(group.id))).toHaveLength(tools.length);
  });
});
