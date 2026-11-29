import { describe, expect, it } from 'vitest';
import type { Fit } from '@eveshipfit/dogma-engine';
import { useFitHistory } from '../useFitHistory';

const fit = (ship: number): Fit => ({
  ship: { type_id: ship },
  items: [],
});

describe('useFitHistory', () => {
  it('记录、撤销、重做', () => {
    const history = useFitHistory(fit(587));
    history.record(fit(588), 'ship');
    history.record(fit(589), 'ship');
    expect(history.canUndo.value).toBe(true);

    expect(history.undo()?.ship.type_id).toBe(588);
    expect(history.undo()?.ship.type_id).toBe(587);
    expect(history.canUndo.value).toBe(false);

    expect(history.redo()?.ship.type_id).toBe(588);
    expect(history.redo()?.ship.type_id).toBe(589);
    expect(history.canRedo.value).toBe(false);
  });

  it('撤销后再记录会截断未来', () => {
    const history = useFitHistory(fit(1));
    history.record(fit(2), 'a');
    history.record(fit(3), 'b');
    history.undo();
    history.record(fit(4), 'c');
    expect(history.canRedo.value).toBe(false);
    expect(history.entries.value.map((entry) => entry.fit.ship.type_id)).toEqual([1, 2, 4]);
  });

  it('jump 到指定历史并 reset', () => {
    const history = useFitHistory(fit(1));
    history.record(fit(2), 'a');
    history.record(fit(3), 'b');
    expect(history.jump(0)?.ship.type_id).toBe(1);
    history.reset(fit(9));
    expect(history.entries.value).toHaveLength(1);
    expect(history.entries.value[0]!.fit.ship.type_id).toBe(9);
  });

  it('导出/恢复持久化历史', () => {
    const history = useFitHistory(fit(1));
    history.record(fit(2), 'a');
    history.record(fit(3), 'b');
    history.undo();

    const state = history.exportState(30);
    const restored = useFitHistory(fit(99));
    expect(restored.restoreState(state)).toBe(true);
    expect(restored.entries.value.map((entry) => entry.fit.ship.type_id)).toEqual([1, 2, 3]);
    expect(restored.index.value).toBe(1);
    expect(restored.undo()?.ship.type_id).toBe(1);
  });

  it('恢复非法历史时保持原状', () => {
    const history = useFitHistory(fit(1));
    expect(history.restoreState(undefined)).toBe(false);
    expect(history.restoreState({ entries: [], index: 0 })).toBe(false);
    expect(history.entries.value[0]!.fit.ship.type_id).toBe(1);
  });

  it('最多保留 100 条', () => {
    const history = useFitHistory(fit(0));
    for (let i = 1; i <= 130; i++) {
      history.record(fit(i), `s${i}`);
    }
    expect(history.entries.value).toHaveLength(100);
    expect(history.entries.value[99]!.fit.ship.type_id).toBe(130);
  });
});
