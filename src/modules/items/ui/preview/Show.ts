/** 按按钮才放的一段特效：光明之子的云、Jita 的烟花。预览和系内地图共用，数据见 shows.mjs */
import { type Camera, Group, type Texture, Vector3 } from 'three';
import { Dust } from './dust';
import { EffectGroup, Lamps, readMesh, type TrafficSource } from './effects';
import type { DdsImage } from './dds';
import { type EffectState, meshKey, PARTICLE_ATLAS, type ShowData } from './modelApi';
import { Particles } from './particles';
import { textureLookup } from './textures';

const NO_TRAFFIC: TrafficSource = { routes: new Map(), spots: new Map() };
const away = new Vector3();

export class Show {
  readonly group = new Group();
  private readonly lamps = new Lamps(0, {});
  private readonly effects: EffectGroup;
  private readonly dust: Dust;
  private readonly particles?: Particles;
  private readonly textures: Texture[] = [];
  private shown: EffectState;
  private last?: number;
  /** 放了几秒 */
  private spent = 0;

  constructor(
    private readonly data: ShowData,
    images: Map<string, DdsImage>,
    private readonly time: { value: number },
  ) {
    const { live, shapes } = data;
    const texture = textureLookup(images, (made) => this.textures.push(made));
    this.shown = live.read();
    this.effects = new EffectGroup(
      this.shown,
      shapes,
      NO_TRAFFIC,
      texture,
      time,
      this.lamps.uniforms,
    );
    const atlas = texture(PARTICLE_ATLAS);
    if (atlas) this.particles = new Particles(atlas);
    this.dust = new Dust(
      this.shown.dust,
      (item) => readMesh(shapes.get(meshKey(item))!, item.area, item.count),
      texture,
      this.particles?.field,
    );
    this.group.add(this.effects.group, this.dust.group);
    if (this.particles) this.group.add(this.particles.mesh);
  }

  /** 改控制器的变量 */
  vary(values: Record<string, number>): void {
    this.data.live.vary(values);
  }

  /** 放完了，飞着的火花也都灭了 */
  get over(): boolean {
    return this.spent > this.data.lasts && !this.particles?.busy;
  }

  /** @param still 不动，直接是稳定的样子 */
  update(camera: Camera, still = false): void {
    const now = this.time.value;
    const { live } = this.data;
    const { elements } = camera.matrixWorld;
    away.setFromMatrixPosition(camera.matrixWorld);
    live.look([elements[8]!, elements[9]!, elements[10]!], away.length());
    if (still) {
      if (this.last === undefined) {
        live.step(0);
        live.rest();
      }
    } else {
      const passed = Math.max(0, now - (this.last ?? now));
      this.spent += passed;
      live.step(passed);
    }
    this.last = now;
    this.shown = live.read();
    this.effects.use(this.shown);
    this.effects.update(now);
    this.dust.use(this.shown.dust);
    this.dust.update(now, camera);
    this.particles?.update(this.shown.emitters, now, now, camera);
  }

  dispose(): void {
    const { tLamps, tLampProfiles } = this.lamps.uniforms;
    tLamps.value.dispose();
    tLampProfiles.value.dispose();
    for (const texture of this.textures) texture.dispose();
    this.group.traverse((item) => {
      const { geometry, material } = item as Partial<Particles['mesh']>;
      geometry?.dispose();
      material?.dispose();
    });
  }
}
