// @vitest-environment node
import { expect, it } from 'vitest';
import { linkEscalations, readEscalations } from '../../../../../scripts/dungeon-wiki/escalate.mjs';
import { escalationsOf } from '../escalations';
import { list } from './fixture';

it('两种写法、并列的几个、章节和显示文字都读得出来；说不会触发的不算', () => {
  expect(
    readEscalations(`
This site can escalate to [[Naval Shipyard]] or alternatively escalate to [[Staging|a base]], [[Starbase#Loot]] and [[Mine (Angel)]].
may escalate into the [[DED complexes|DED rated]] [[Outpost]] complex
Destroying all ships does not trigger an escalation. Other variations exist: [[Hidden Den]]`),
  ).toEqual({
    to: ['naval shipyard', 'staging', 'starbase', 'mine', 'ded complexes', 'outpost'],
    from: [],
  });
  expect(readEscalations("Escalates from<br>[[Angel Den]]<br />[[Angel's Yard]]").from).toEqual([
    'angel den',
    'angel s yard',
  ]);
});

it('两边的页面都写了才算互相印证；清单里没有的、指向自己的不收', () => {
  const page = (title: string, text: string) => ({ title, names: [title], text });
  const den = page('Den', 'escalates to [[Maze]] or [[Nowhere]], escalates to [[Den]]');
  const yard = page('Yard', 'may escalate to [[Maze]]');
  const maze = page('The Maze', 'Escalates from [[Den]]');
  const known = new Map([
    ['den', 'Den'],
    ['yard', 'Yard'],
    ['maze', 'Maze'],
    ['the maze', 'Maze'],
  ]);
  expect(linkEscalations([den, yard, maze], known)).toEqual([
    { from: 'Den', to: 'Maze', pages: [den, maze], both: true },
    { from: 'Yard', to: 'Maze', pages: [yard], both: false },
  ]);
});

it('同名的版本都写去向；来源只写在远征上，不写在扫出来的同名站点上', () => {
  const { sites } = list();
  const [den, expedition, rally] = sites as [
    (typeof sites)[0],
    (typeof sites)[0],
    (typeof sites)[0],
  ];
  const pages = ['Rally', 'Den'].map((title) => ({
    title,
    url: title,
    revision: 1,
    timestamp: '',
  }));
  const file = {
    pages,
    links: [
      { from: rally.id, to: expedition.id, checked: false as const, pages: [0] },
      { from: 999, to: expedition.id, pages: [1] },
    ],
  };
  expect(escalationsOf(file, sites, rally)).toEqual({
    to: [{ site: expedition, checked: false }],
    from: [],
    pages: [pages[0]],
  });
  expect(escalationsOf(file, sites, expedition).from).toEqual([{ site: rally, checked: false }]);
  expect(escalationsOf(file, sites, den)).toEqual({ to: [], from: [], pages: [] });
});
