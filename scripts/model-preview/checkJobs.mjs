/** 检查要查哪些、怎么分给几个线程、结果怎么对账。不读文件也不联网。 */

const effectsKey = ({ model, options }) =>
  [model.hull, options.look?.faction ?? model.faction].join('|');

/**
 * 全部要查的，一件一条。
 * @param models 物品编号 → 模型
 * @param skins 涂装，不查时是空的
 * @param parts 查不查子系统组合
 * @param optionsOf 换上涂装或子系统以后的选项
 */
export async function listJobs({ models, skins = [], parts = false, optionsOf }) {
  const byHull = [...models].sort(([, a], [, b]) => a.hull.localeCompare(b.hull));
  // 几千个 NPC 共用一千来种外观，除了名称都一样的只查一件
  const looks = new Map();
  for (const [typeID, model] of byHull) {
    const look = JSON.stringify({ ...model, name: undefined });
    if (!looks.has(look)) looks.set(look, [typeID, model]);
  }
  const jobs = [];
  const add = async (title, name, model, chosen) =>
    jobs.push({ title, name, model, options: await optionsOf(model, chosen) });

  for (const [typeID, model] of looks.values()) {
    await add('models', `${typeID} ${model.name.en}`, model, {});
  }
  const shipSkins = new Map();
  for (const skin of skins) {
    for (const typeID of skin.ships) {
      if (!shipSkins.has(typeID)) shipSkins.set(typeID, []);
      shipSkins.get(typeID).push(skin);
    }
  }
  for (const [typeID, model] of byHull) {
    for (const skin of shipSkins.get(typeID) ?? []) {
      const name = `${skin.id} ${skin.name.en} / ${typeID} ${model.name.en}`;
      await add('skins', name, model, { skin: skin.id });
    }
  }
  if (parts) {
    const numbers = [1, 2, 3];
    const all = numbers.flatMap((a) =>
      numbers.flatMap((b) => numbers.flatMap((c) => numbers.map((d) => [a, b, c, d]))),
    );
    for (const [typeID, model] of byHull.filter(([, { slots }]) => slots)) {
      for (const chosen of all) {
        const name = `${typeID} ${model.name.en} ${chosen.join('')}`;
        await add('subsystems', name, model, { parts: chosen });
      }
    }
  }
  return jobs;
}

/** 一批最多几种特效：太大的话最后会剩一个线程慢慢算 */
const MOST_KEYS = 4;

/**
 * 分成一批一批的，里面是 `jobs` 的编号。特效一样的一定在同一批里，只算一次；同一种船体的尽量在一起，
 * 模型只解码一次。多的排前面。
 */
export function batchesOf(jobs) {
  const hulls = new Map();
  jobs.forEach((job, n) => {
    // 子系统组合不算特效的动画，另外分
    const hull = `${job.title === 'subsystems' ? 'subsystems ' : ''}${job.model.hull || job.name}`;
    const key = effectsKey(job);
    if (!hulls.has(hull)) hulls.set(hull, new Map());
    const keys = hulls.get(hull);
    if (!keys.has(key)) keys.set(key, []);
    keys.get(key).push(n);
  });
  const batches = [];
  for (const keys of hulls.values()) {
    const groups = [...keys.values()];
    for (let i = 0; i < groups.length; i += MOST_KEYS) {
      batches.push(groups.slice(i, i + MOST_KEYS).flat());
    }
  }
  return batches.sort((a, b) => b.length - a.length);
}

/**
 * 对账：每一件都要有结果，少一件也算失败。
 * @param results 和 `jobs` 同样的顺序，没查到的是空的
 */
export function summaryOf(jobs, results) {
  const titles = [...new Set(jobs.map(({ title }) => title))];
  return titles.map((title) => {
    const failed = [];
    let total = 0;
    jobs.forEach((job, n) => {
      if (job.title !== title) return;
      total++;
      const result = results[n];
      const error = result ? result.error : 'not checked';
      if (error !== undefined) failed.push(`${job.name}: ${error}`);
    });
    return { title, total, failed };
  });
}
