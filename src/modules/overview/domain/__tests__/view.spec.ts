import { describe, expect, it } from 'vitest';
import { SAMPLES, screenY } from '../samples';
import { buildScene, SCENE_CATEGORIES, SCENE_IDS } from '../scenes';
import { placeInSpace, projector, START_ANGLE, turn } from '../view';

const SIZE = { width: 672, height: 600 };
const ALL = SCENE_IDS.flatMap((id) => buildScene(id).objects);

describe('太空画面的视角', () => {
  it('没转动时每个对象都在原来的画面位置', () => {
    const project = projector(START_ANGLE, SIZE);
    for (const object of ALL.filter((item) => !item.place)) {
      const point = project(placeInSpace(object, SIZE))!;
      expect(point.x).toBeCloseTo(object.x, 4);
      expect(point.y).toBeCloseTo(screenY(object.y), 4);
    }
  });

  it('很远的对象按真实距离放', () => {
    for (const object of ALL.filter((item) => item.distance > 150_000))
      expect(Math.hypot(...placeInSpace(object, SIZE)) / object.distance).toBeCloseTo(1, 6);
  });

  it.each(SCENE_CATEGORIES.battle)('会战（%s）转到侧面，附近的对象仍然大多在画面里', (id) => {
    const near = buildScene(id).objects.filter((item) => item.distance < 150_000);
    const project = projector(turn(START_ANGLE, Math.PI / 2 / 0.006, 0), SIZE);
    const inside = near.filter((item) => {
      const point = project(placeInSpace(item, SIZE));
      return point && point.x > 0 && point.x < 100 && point.y > 0 && point.y < 100;
    });
    expect(inside.length / near.length).toBeGreaterThan(0.9);
  });

  it('绕着自己的舰船转：近处跟着鼠标走，远处的背景反向；转一整圈回到原处，俯仰到正上方为止', () => {
    const war = placeInSpace(
      SAMPLES.find((item) => item.id === 'war')!,
      SIZE,
    );
    const start = projector(START_ANGLE, SIZE)(war)!;
    const round = turn(START_ANGLE, (Math.PI * 2) / 0.006, 0);
    expect(projector(round, SIZE)(war)!.x).toBeCloseTo(start.x, 4);
    expect(turn(START_ANGLE, 0, 10_000).pitch).toBe(Math.PI / 2);
    // 镜头前方远处的空间站：往右拖时往左移，转到背后就看不到了
    const far = placeInSpace(
      SAMPLES.find((item) => item.id === 'station')!,
      SIZE,
    );
    const before = projector(START_ANGLE, SIZE)(far)!;
    expect(projector(turn(START_ANGLE, 10, 0), SIZE)(far)!.x).toBeLessThan(before.x);
    // 舰船和镜头之间的点
    const close = [0, 0, -20_000] as const;
    expect(projector(turn(START_ANGLE, 10, 0), SIZE)(close)!.x).toBeGreaterThan(50);
    expect(projector(turn(START_ANGLE, Math.PI / 0.006, 0), SIZE)(far)).toBeUndefined();
  });
});
