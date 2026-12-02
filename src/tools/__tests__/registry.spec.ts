import { describe, expect, it } from 'vitest';
import { blocksOf, toolSections, tools, toolsIn, type Tool } from '../registry';

const fake = (route: string, section?: Tool['section']): Tool => ({ ...tools[0]!, route, section });

describe('blocksOf（制造菜单按产业链分段）', () => {
  it('段按固定顺序排列，未分段的在最前，空段不出现', () => {
    const blocks = blocksOf([
      fake('plan', 'planning'),
      fake('mfg', 'manufacturing'),
      fake('loose'),
      fake('refine', 'materials'),
    ]);
    expect(blocks.map((b) => b.section)).toEqual([null, 'materials', 'manufacturing', 'planning']);
    expect(blocksOf([fake('mfg', 'manufacturing')]).map((b) => b.section)).toEqual(['manufacturing']);
  });

  it('现有工具的分段：精炼、采矿在材料，研究在图纸，工业在制造', () => {
    const production = blocksOf(toolsIn('production'));
    expect(production.map((b) => [b.section, b.tools.map((t) => t.route)])).toEqual([
      ['materials', ['mining', 'reprocess', 'pi']],
      ['blueprints', ['research', 'copying', 'invention', 'reverse-engineering']],
      ['manufacturing', ['reaction', 'industry']],
      ['planning', ['industry-plan']],
    ]);
  });

  it('所有工具的 section 都是合法值，旧路由名保持不变', () => {
    const sections = tools.flatMap((tool) => (tool.section ? [tool.section] : []));
    expect(sections.filter((section) => !toolSections.includes(section))).toEqual([]);
    expect(['mining', 'reprocess', 'pi', 'research', 'copying', 'invention', 'reverse-engineering', 'reaction', 'industry'].every((r) => tools.some((t) => t.route === r))).toBe(true);
  });
});
