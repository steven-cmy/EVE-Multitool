import type { EsiFitting } from '@eveshipfit/dogma-engine';
import { getEngineClient } from './engine/client';

export interface TheoreticalDps {
  /** 武器 + 无人机 + 舰载机，计入换弹。 */
  dps: number;
  weaponDps: number;
  droneDps: number;
  fighterDps: number;
}

/**
 * 按一套装配（ESI 已保存装配的形态）和技能算理论 DPS，默认无人机全放出、使用引擎默认环境。
 * 引擎在 Worker 里运行，首次调用会加载数据。
 */
export async function estimateTheoreticalDps(fitting: EsiFitting, skills: Record<number, number>): Promise<TheoreticalDps> {
  const client = getEngineClient();
  await client.init();
  const { fit } = await client.importFit('esi', fitting, skills);
  const { stats } = await client.calculate({ fit, skills, validate: false });
  return { dps: stats.withReload.total, weaponDps: stats.weaponDps, droneDps: stats.droneDps, fighterDps: stats.fighterDps };
}
