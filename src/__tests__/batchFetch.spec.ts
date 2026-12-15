/**
 * 全项目规则静态检查：用 TypeScript 语法树检查 src/modules/** 里在循环（for / while / map /
 * forEach / filter / flatMap 等）中调用逐物品接口 getMarketOrders / getMarketStats / getType /
 * getTypeDogma / getBlueprint 的位置，必须列入白名单并写明理由。
 * 新增批量页面请先在前端去重并按每批 ≤1000 调批量接口；白名单有理由长度和过期条目检查。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const TARGETS = new Set([
  'getMarketOrders',
  'getMarketStats',
  'getType',
  'getTypeDogma',
  'getBlueprint',
]);
const LOOP_METHODS = new Set([
  'map',
  'forEach',
  'filter',
  'flatMap',
  'some',
  'every',
  'reduce',
  'reduceRight',
  'find',
  'findIndex',
  'sort',
]);

const WHITELIST: Record<string, string> = {
  'src/modules/appraisal/ui/AppraisalView.vue :: const orders = await getMarketOrders(location.regionId, typeId);':
    'M1 回退逐物品直连 ESI 路径（取消时在 while 循环里停止发新请求）',
  'src/modules/appraisal/ui/AppraisalView.vue :: await Promise.all(missingProducts.map(async (id) => [id, await getType(id)] as const)),':
    'M2 仅搜索索引里没有的 id 时回退 getType',
  'src/modules/appraisal/ui/AppraisalView.vue :: await Promise.all(missingIDs.map(async (id) => [id, await getType(id)] as const)),':
    'M2 仅搜索索引里没有的 id 时回退 getType',
  'src/modules/battle-report/ui/useBrExpand.ts :: const types = await Promise.all(missing.map((id) => getType(id).catch(() => undefined)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/battle-report/ui/useBrExpand.ts :: needGroups.map((id) => getType(id).catch(() => undefined)),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitAmmo.ts :: getType(item.type_id),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitAmmo.ts :: getTypeDogma(item.type_id),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitAmmo.ts :: chargeVolume.set(chargeID, (await getType(chargeID))?.volume ?? 0);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitCharges.ts :: dogmas.set(id, await getTypeDogma(id).catch(() => undefined));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitCharges.ts :: const { groups, size } = chargeAttributes(await getTypeDogma(typeID));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitInfo.ts :: const groupType = await getType(group.typeID).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitModes.ts :: const types = await Promise.all(ids.map((id) => getType(id)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitPricing.ts :: const type = await getType(id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitSlots.ts :: const type = await getType(entry[0]).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitSlots.ts :: const chargeType = await getType(entry.item.charge.type_id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitSlots.ts :: const chargeDogma = await getTypeDogma(entry.item.charge.type_id).catch(() => undefined);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitView.ts :: const dogma = await getTypeDogma(item.type_id);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/fitting/ui/useFitView.ts :: const type = await getType(item.type_id);':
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
  'src/modules/industry/ui/IndustryView.vue :: const type = await getType(id);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/IndustryView.vue :: const type = await getType(entry.type_id);':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/typeTabs/ActivityBlock.vue :: const entries = await Promise.all(list.map((id) => getType(id).catch(() => undefined)));':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/typeTabs/IndustryTab.vue :: getBlueprint(bpRef.blueprintTypeID),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/industry/ui/typeTabs/IndustryTab.vue :: getType(bpRef.blueprintTypeID),':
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
  'src/modules/items/ui/attributeModel.ts :: getType(entry.value).then((type) => {':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/market/ui/analysis/ComparePanel.vue :: getMarketOrders(hub.regionId, props.typeId),':
    '既有逐物品/单物品读取（非本计划迁移范围，后续如批量接口可用再迁）',
  'src/modules/mining/domain/harvest/data.ts :: const [type, dogma] = await Promise.all([getType(typeID), getTypeDogma(typeID)]);':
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

const scriptCode = (file: string, raw: string): string | undefined => {
  if (!file.endsWith('.vue')) return raw;
  const match = /<script[^>]*>([\s\S]*?)<\/script>/.exec(raw);
  if (!match) return undefined;
  const before = raw.slice(0, match.index + match[0].indexOf('>') + 1);
  // 用空行补齐 <script> 前的行数，让语法树里的行号和原文件一致
  return '\n'.repeat(before.split('\n').length - 1) + match[1];
};

const occurrences = (): string[] => {
  const root = process.cwd();
  const found: string[] = [];
  for (const file of sourceFiles(join(root, 'src/modules'))) {
    const raw = readFileSync(file, 'utf8');
    const code = scriptCode(file, raw);
    if (code === undefined) continue;
    const sourceFile = ts.createSourceFile(
      file,
      code,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TS,
    );
    const lines = raw.split(/\r?\n/);
    const visit = (node: ts.Node, inLoop: boolean) => {
      let loop = inLoop;
      if (
        ts.isForStatement(node) ||
        ts.isForInStatement(node) ||
        ts.isForOfStatement(node) ||
        ts.isWhileStatement(node) ||
        ts.isDoStatement(node)
      ) {
        loop = true;
      }
      if (ts.isCallExpression(node)) {
        if (
          ts.isPropertyAccessExpression(node.expression) &&
          LOOP_METHODS.has(node.expression.name.text)
        ) {
          loop = true;
        }
        const name = ts.isIdentifier(node.expression)
          ? node.expression.text
          : ts.isPropertyAccessExpression(node.expression)
            ? node.expression.name.text
            : undefined;
        if (name && TARGETS.has(name) && inLoop) {
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line;
          const key = `${relative(root, file)} :: ${(lines[line] ?? '').trim()}`;
          if (!found.includes(key)) found.push(key);
        }
      }
      ts.forEachChild(node, (child) => visit(child, loop));
    };
    visit(sourceFile, false);
  }
  return found;
};

describe('逐物品接口循环调用白名单', () => {
  it('新增的循环逐物品调用必须列入白名单并说明理由', () => {
    const current = occurrences();
    const unknown = current.filter((key) => !(key in WHITELIST));
    expect(unknown).toEqual([]);
  });

  it('白名单不能有过期条目，且每条理由不能过短', () => {
    const current = new Set(occurrences());
    const stale = Object.keys(WHITELIST).filter((key) => !current.has(key));
    expect(stale).toEqual([]);
    for (const reason of Object.values(WHITELIST)) {
      expect(reason.trim().length).toBeGreaterThanOrEqual(5);
    }
  });
});
