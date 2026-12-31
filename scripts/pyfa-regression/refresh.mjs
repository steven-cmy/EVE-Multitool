// 用新版 PyFa 的静态数据重算现有对拍夹具的答案，不重新挑选装配、不改变用例条件。
//
//   node scripts/pyfa-regression/refresh.mjs <PyFa 源码目录>
//
// 调用前应先把 devDependency @eveshipfit/sde-pyfa 换成与 PyFa 新数据版本一致的
// @eveshipfit/sde，并准备好 PyFa 的 eve.db（见 README.md）。
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const fixtureDir = join(root, 'src/modules/fitting/domain/__tests__/fixtures/pyfa');
const pyfaDir = resolve(process.argv[2] ?? '');

if (!process.argv[2]) {
  console.error('usage: node scripts/pyfa-regression/refresh.mjs <PyFa src dir>');
  process.exit(1);
}

const sdeVersion = JSON.parse(
  readFileSync(join(root, 'node_modules/@eveshipfit/sde-pyfa/package.json'), 'utf8'),
).version;
const pyfaSde = Number(sdeVersion.split('.')[1]);
if (!Number.isFinite(pyfaSde)) {
  throw new Error(`cannot read build from @eveshipfit/sde-pyfa version ${sdeVersion}`);
}

const tempDir = mkdtempSync(join(tmpdir(), 'pyfa-refresh-'));

function runPyfa(input) {
  const inputFile = join(tempDir, 'input.json');
  const outputFile = join(tempDir, 'output.json');
  writeFileSync(inputFile, JSON.stringify(input));
  try {
    execFileSync(
      'uv',
      [
        'run',
        '--no-default-groups',
        'python',
        join(here, 'pyfa_stats.py'),
        '.',
        inputFile,
        outputFile,
      ],
      { cwd: pyfaDir, stdio: 'inherit' },
    );
    return JSON.parse(readFileSync(outputFile, 'utf8'));
  } finally {
    rmSync(inputFile, { force: true });
    rmSync(outputFile, { force: true });
  }
}

function inputCases(source) {
  const efts = source.efts;
  return source.cases.map((entry) => {
    const eft = efts[entry.id.split('#')[0]];
    if (!eft) {
      throw new Error(`${entry.id}: missing EFT`);
    }
    const levels =
      typeof entry.skills === 'number'
        ? Object.fromEntries(source.skillIDs.map((id) => [id, entry.skills]))
        : Object.fromEntries(
            source.skillIDs.map((id, index) => [id, Number(entry.skills[index] ?? 0)]),
          );
    const boosterFits = (entry.boosts?.fits ?? []).map((id) => {
      if (!efts[id]) {
        throw new Error(`${entry.id}: missing booster EFT ${id}`);
      }
      return efts[id];
    });
    return {
      id: entry.id,
      eft,
      cfg: {
        damage: entry.damage,
        security: entry.security ?? 0,
        environment: entry.environment ?? [],
        links: entry.boosts?.links ?? [],
        boosters_fits: boosterFits,
        resolved: {
          skills: levels,
          implants: entry.implants,
          boosters: entry.boosters,
          states: entry.states,
          drones: entry.drones,
          fighters: entry.fighters,
          mode: entry.mode,
        },
      },
    };
  });
}

function expectedOf(result, fields, entry) {
  if (!result || result.error) {
    throw new Error(`${entry.id}: ${result?.error ?? 'missing result'}`);
  }
  return fields.map((field) => {
    const value = result.stats[field];
    return typeof value === 'number' ? Number(value.toPrecision(10)) : value;
  });
}

for (const name of ['cases.json', 'structures.json', 'boosts.json', 'environments.json']) {
  const path = join(fixtureDir, name);
  const source = JSON.parse(readFileSync(path, 'utf8'));
  const output = runPyfa(inputCases(source));
  const results = new Map(output.map((result) => [result.id, result]));
  const cases = source.cases.map((entry) => ({
    ...entry,
    expected: expectedOf(results.get(entry.id), source.fields, entry),
  }));
  writeFileSync(path, `${JSON.stringify({ ...source, pyfaSde, cases })}\n`);
  console.log(`${name}: ${cases.length} cases`);
}

{
  const path = join(fixtureDir, 'graphs.json');
  const source = JSON.parse(readFileSync(path, 'utf8'));
  const output = runPyfa({ cases: inputCases(source), graphs: source.graphs });
  const results = new Map(output.cases.map((result) => [result.id, result]));
  const cases = source.cases.map((entry) => ({
    ...entry,
    expected: expectedOf(results.get(entry.id), source.fields, entry),
  }));
  const graphs = source.graphs.map((graph, index) => {
    const result = output.graphs[index];
    if (!result || result.error) {
      throw new Error(`graph ${index} ${graph.attacker}: ${result?.error ?? 'missing result'}`);
    }
    return {
      ...graph,
      values: result.values.map((value) => Number(value.toPrecision(8))),
    };
  });
  writeFileSync(path, `${JSON.stringify({ ...source, pyfaSde, cases, graphs })}\n`);
  console.log(`graphs.json: ${cases.length} cases, ${graphs.length} graphs`);
}

rmSync(tempDir, { recursive: true, force: true });
