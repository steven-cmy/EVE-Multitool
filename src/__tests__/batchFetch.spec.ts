/**
 * 全项目规则静态检查：src/modules/** 里在 map / for 循环中调用逐物品接口
 * （getMarketOrders / getMarketStats / getType / getTypeDogma / getBlueprint）的位置必须列入白名单。
 * 新增大批量物品页面请先在前端去重并按每批 ≤1000 调批量接口；确实只能逐个的特殊场景才更新白名单并写明理由。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const TARGETS =
  /\b(?:getMarketOrders|getMarketStats(?:Batch)?|getType|getTypeDogma|getBlueprint)\s*\(/g;

const WHITELIST: Record<string, string> = {
  'src/modules/appraisal/ui/AppraisalView.vue :: await Promise.all(missingProducts.map(async (id) => [id, await getType(id)] as const)),':
    '仅搜索索引里没有的 id 时回退 getType（M2 规则允许）',
  'src/modules/appraisal/ui/AppraisalView.vue :: await Promise.all(missingIDs.map(async (id) => [id, await getType(id)] as const)),':
    '仅搜索索引里没有的 id 时回退 getType（M2 规则允许）',
  'src/modules/battle-report/domain/killValue.ts :: const stats = await getMarketStatsBatch(jita(), wanted);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/battle-report/ui/useBrExpand.ts :: const types = await Promise.all(missing.map((id) => getType(id).catch(() => undefined)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/battle-report/ui/useBrExpand.ts :: needGroups.map((id) => getType(id).catch(() => undefined)),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/domain/boosters.ts :: const dogma = await getTypeDogma(typeID);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/ModuleBrowser.vue :: const dogma = await getTypeDogma(typeID).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitCharges.ts :: dogmas.set(id, await getTypeDogma(id).catch(() => undefined));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitCharges.ts :: const { groups, size } = chargeAttributes(await getTypeDogma(typeID));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitInfo.ts :: const groupType = await getType(group.typeID).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitModes.ts :: const types = await Promise.all(ids.map((id) => getType(id)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitPlace.ts :: const dogma = await getTypeDogma(typeID);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitPricing.ts :: const type = await getType(id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitPricing.ts :: getMarketStatsBatch(marketStore.location, ids).catch(() => new Map<number, MarketStats>()),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitSlots.ts :: const dogma = await getTypeDogma(target.type_id);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitSlots.ts :: const type = await getType(entry[0]).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitSlots.ts :: const dogma = await getTypeDogma(typeID);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitView.ts :: const dogma = await getTypeDogma(item.type_id);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/store/usePlan.ts :: const dogma = await getTypeDogma(row[0]).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/Activities/InventionPanel.vue :: const dogma = await getTypeDogma(row[0]).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/Activities/ReverseEngineeringPanel.vue :: const dogma = await getTypeDogma(row[0]).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/IndustrySetup.vue :: const types = await Promise.all(skillIds.map((id) => getType(id).catch(() => undefined)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/IndustryView.vue :: baseMaterials.value.map((material) => getType(material.typeID)),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/typeTabs/ActivityBlock.vue :: const entries = await Promise.all(list.map((id) => getType(id).catch(() => undefined)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/typeTabs/IndustryTab.vue :: getBlueprint(bpRef.blueprintTypeID),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/items/ui/MarketView.vue :: const types = await Promise.all(ids.map((typeId) => getType(typeId)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/items/ui/TypeBonuses.vue :: const types = await Promise.all(ids.map((id) => getType(id)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/items/ui/TypeCompare.vue :: Promise.all(picked.ids.map((id) => getType(id).catch(() => undefined))),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/items/ui/TypeCompare.vue :: Promise.all(picked.ids.map((id) => getTypeDogma(id).catch(() => undefined))),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/items/ui/TypeSkills.vue :: const types = await Promise.all(ids.map((id) => getType(id).catch(() => undefined)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/mining/domain/harvest/data.ts :: const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/mining/ui/MiningSetup.vue :: const type = await getType(id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/mining/ui/harvest/GasHarvest.vue :: const types = await Promise.all(typeIds.map((typeId) => getType(typeId)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/mining/ui/harvest/HarvestCalculator.vue :: const type = await getType(id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/reprocess/ui/ReprocessView.vue :: loaded[merged.indexOf(line)]?.type ?? (await getType(line.typeID).catch(() => undefined));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/reprocess/ui/ReprocessView.vue :: const type = await getType(id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
};

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory())
      return entry.name === '__tests__' ? [] : sourceFiles(join(dir, entry.name));
    return /\.(ts|vue)$/.test(entry.name) ? [join(dir, entry.name)] : [];
  });

const occurrences = (): string[] => {
  const root = process.cwd();
  const found: string[] = [];
  for (const file of sourceFiles(join(root, 'src/modules'))) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]!;
      TARGETS.lastIndex = 0;
      if (!TARGETS.test(line)) continue;
      const context = lines
        .slice(Math.max(0, index - 2), Math.min(lines.length, index + 3))
        .join('\n');
      const inLoop = /\.(?:map|forEach)\s*\(|\bfor\s*\(/.test(context);
      if (!inLoop) continue;
      const key = `${relative(root, file)} :: ${line.trim()}`;
      if (!found.includes(key)) found.push(key);
    }
  }
  return found;
};

describe('逐物品接口循环调用白名单', () => {
  it('新增的循环逐物品调用必须列入白名单并说明理由', () => {
    const unknown = occurrences().filter((key) => !(key in WHITELIST));
    expect(unknown).toEqual([]);
  });

  it('白名单里的理由不能为空', () => {
    for (const reason of Object.values(WHITELIST)) {
      expect(reason.trim()).not.toBe('');
    }
  });
});
