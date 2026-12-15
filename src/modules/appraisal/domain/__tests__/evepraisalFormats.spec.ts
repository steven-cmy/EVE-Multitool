/**
 * go-evepraisal 格式样例（https://github.com/steven-cmy/go-evepraisal，MIT License,
 * Copyright (c) 2017 Kevin McDonald）的移植测试；只保留物品名称与数量，玩家名/配装名等非物品字段去掉。
 */
import { describe, expect, it } from 'vitest';
import { parseLines } from '../parse';

const items = (text: string) =>
  parseLines(text).lines.map((line) => ({
    name: line.name,
    quantity: line.quantity,
    ...(line.bpc && { bpc: true, bpcRuns: line.bpcRuns }),
  }));

describe('go-evepraisal 格式', () => {
  it('带小数的数量只取整数部分', () => {
    expect(items('331.0\tAqueous Liquids\tNot routed\n123.12\tGriffin\n456.3\tMaulus')).toEqual([
      { name: 'Aqueous Liquids', quantity: 331 },
      { name: 'Griffin', quantity: 123 },
      { name: 'Maulus', quantity: 456 },
    ]);
    expect(items('\tAqueous Liquids\t305.0\t3.05\n\tAqueous Liquids\t205.0')).toEqual([
      { name: 'Aqueous Liquids', quantity: 305 },
      { name: 'Aqueous Liquids', quantity: 205 },
    ]);
    // 千分位写法仍然是千位
    expect(items('1.234 Tritanium\n1,234 Tritanium')).toEqual([
      { name: 'Tritanium', quantity: 1234 },
      { name: 'Tritanium', quantity: 1234 },
    ]);
  });

  it('采矿账本', () => {
    expect(
      items(
        [
          '2018.03.01\t Bright Spodumain\t24,993\t399,888 m³\t33,796,534 ISK\tQ-02UL',
          '2018.03.01\t Gleaming Spodumain\t15,926\t254,816 m³\t19,282,085 ISK\t7UTB-F',
          '2018.03.02\t Gleaming Spodumain\t3,393\t54,288 m³\t4,108,006 ISK\t7UTB-F',
          '2018.03.02\t Gneiss\t48,000\t240,000 m³\t53,464,799 ISK\t31X-RE',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Bright Spodumain', quantity: 24993 },
      { name: 'Gleaming Spodumain', quantity: 15926 },
      { name: 'Gleaming Spodumain', quantity: 3393 },
      { name: 'Gneiss', quantity: 48000 },
    ]);
  });

  it('月矿账本两种列格式与表头', () => {
    expect(
      items(
        [
          '2019.01.19\tCorp name\tminer 1\tYtterbite\t8,625\t86,250 m³\t70,377,757 ISK',
          '2019.01.19\tCorp name\tminer 1\tBountiful Ytterbite\t2,940\t29,400 m³\t38,004,556 ISK',
          '2019.01.19\tCorp name\tminer 2\tYtterbite\t7,667\t76,670 m³\t62,560,726 ISK',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Ytterbite', quantity: 8625 },
      { name: 'Bountiful Ytterbite', quantity: 2940 },
      { name: 'Ytterbite', quantity: 7667 },
    ]);
    expect(
      items(
        [
          'Timestamp\tCorporation\tPilot\tOre Type\tQuantity\tVolume\tEst. Price\tOre TypeID\tSolarSystemID',
          '2019.01.19\tCorp Name\tminer 1\tYtterbite\t8625\t86250\t70377757\t45513\t30003687',
          '2019.01.19\tCorp Name\tminer 1\tBountiful Ytterbite\t2940\t29400.0\t38004556\t46318\t30003687',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Ytterbite', quantity: 8625 },
      { name: 'Bountiful Ytterbite', quantity: 2940 },
    ]);
  });

  it('查看容器内容 / 货柜扫描', () => {
    expect(
      items(
        [
          'Nitrogen Isotopes\tIce Product\tFuel Bay\t20000',
          'Hornet EC-300\tElectronic Warfare Drone\t50',
          'Giant Secure Container\tSecure Cargo Container\t\t1',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Nitrogen Isotopes', quantity: 20000 },
      { name: 'Hornet EC-300', quantity: 50 },
      { name: 'Giant Secure Container', quantity: 1 },
    ]);
  });

  it('工业窗口蓝图页不当成数量、材料 (N Units) 与表头', () => {
    expect(
      items(
        [
          "Cap Booster 3200 Blueprint\t10\t0\t-1\t2\tNU4-2G - Writer's Workshop\tItem hangar\tCapacitor Booster Charge",
          "Deflection Shield Emitter Blueprint\t10\t20\t-1\t0\tNU4-2G - Writer's Workshop\tItem hangar\tConstruction Components",
          'Victorieux Luxury Yacht Blueprint\t0\t0\t1\tCruiser',
          "2 x Medium Warhead Rigor Catalyst I Blueprint\t0\t0\t-1\t3\tNU4-2G - Writer's Workshop\tItem hangar\tRig Launcher",
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Cap Booster 3200 Blueprint', quantity: 1, bpc: true, bpcRuns: 2 },
      { name: 'Deflection Shield Emitter Blueprint', quantity: 1 },
      { name: 'Victorieux Luxury Yacht Blueprint', quantity: 1, bpc: true, bpcRuns: 1 },
      {
        name: 'Medium Warhead Rigor Catalyst I Blueprint',
        quantity: 2,
        bpc: true,
        bpcRuns: 3,
      },
    ]);
    expect(items('Tritanium (4662 Units)\nPyerite (1857 Units)')).toEqual([
      { name: 'Tritanium', quantity: 4662 },
      { name: 'Pyerite', quantity: 1857 },
    ]);
    expect(
      items(
        [
          'Components\t\t\t\t',
          'Item\tRequired\tAvailable\tEst. Unit price\ttypeID',
          'Plasma Thruster\t30\t0\t75199.17\t11530',
          'Minerals\t\t\t\t',
          'Morphite\t38\t0\t10558.3\t11399',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Plasma Thruster', quantity: 30 },
      { name: 'Morphite', quantity: 38 },
    ]);
  });

  it('单引号千分位、名称后缀冒号/星号、合同物品交换、蓝图版本后缀', () => {
    expect(
      items(
        [
          "9'584'701 x Tritanium",
          "Tritanium 9'584'702",
          "Tritanium x 9'584'703",
          "12'000 Tengu",
          'Tritanium: 53333',
          'Armor Plates*\t477',
          'Chiral Structures*\t8’865\tGrundlegende Güter – Rang 1*\tPlanetarische Güter*',
          'Zircon x 21163 (Item Exchange)',
          '10 Plagioclase Mining Crystal I Blueprint (Original)',
          '10 Plagioclase Mining Crystal I Blueprint (Copy)',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Tritanium', quantity: 9584701 },
      { name: 'Tritanium', quantity: 9584702 },
      { name: 'Tritanium', quantity: 9584703 },
      { name: 'Tengu', quantity: 12000 },
      { name: 'Tritanium', quantity: 53333 },
      { name: 'Armor Plates', quantity: 477 },
      { name: 'Chiral Structures', quantity: 8865 },
      { name: 'Zircon', quantity: 21163 },
      { name: 'Plagioclase Mining Crystal I Blueprint', quantity: 10 },
      { name: 'Plagioclase Mining Crystal I Blueprint', quantity: 10, bpc: true },
    ]);
  });

  it('钱包交易明细', () => {
    expect(
      items(
        '2014.01.04 16:08\tStorm Command Center\t200,000.00 ISK\t1\t-200,000.00 ISK\tISK\tlady scarlette\tOtanuomi IV - Moon 4',
      ),
    ).toEqual([{ name: 'Storm Command Center', quantity: 1 }]);
    expect(
      items(
        '2014.01.04 05:49:31\tMarket Escrow\t-251.00 ISK\t325.22 ISK\tMarket escrow authorized by: Me',
      ),
    ).toEqual([]);
  });

  it('勘测扫描里只有矿名的行跳过', () => {
    expect(
      items(
        [
          'Pyroxeres\t1,919\t5,842 m',
          'Pyroxeres\t11,595\t7,180 m',
          'Scordite',
          'Veldspar',
          'Veldspar\t10\t12 km',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Pyroxeres', quantity: 1919 },
      { name: 'Pyroxeres', quantity: 11595 },
      { name: 'Veldspar', quantity: 10 },
    ]);
  });

  it('定向扫描与配装页签', () => {
    expect(
      items(
        [
          '+\tNoctis\t3,225 m',
          '+\tThrasher\t12 km',
          "some dude's Stabber Fleet Issue\tStabber Fleet Issue\t-",
          'Wreck\tTayra\t82 km',
          'Otanuomi V - Moon 11\tMoon\t10.4 AU',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Noctis', quantity: 1 },
      { name: 'Thrasher', quantity: 1 },
      { name: 'Stabber Fleet Issue', quantity: 1 },
      { name: 'Tayra', quantity: 1 },
      { name: 'Moon', quantity: 1 },
    ]);
    expect(
      items(
        [
          'High power',
          '5x Heavy Missile Launcher II',
          'Medium power',
          '1x Large Shield Extender II',
          '2x Adaptive Invulnerability Field II',
          'Low power',
          '1x Damage Control II',
          'Rig Slot',
          '1x Medium Ancillary Current Router I',
          'Sub System',
          '1x Tengu Offensive - Accelerated Ejection Bay',
          'Charges',
          '8,718x Caldari Navy Scourge Heavy Missile',
          'Drones',
          '12 Warrior II',
          'Fuel',
          'Helium Isotopes',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Heavy Missile Launcher II', quantity: 5 },
      { name: 'Large Shield Extender II', quantity: 1 },
      { name: 'Adaptive Invulnerability Field II', quantity: 2 },
      { name: 'Damage Control II', quantity: 1 },
      { name: 'Medium Ancillary Current Router I', quantity: 1 },
      { name: 'Tengu Offensive - Accelerated Ejection Bay', quantity: 1 },
      { name: 'Caldari Navy Scourge Heavy Missile', quantity: 8718 },
      { name: 'Warrior II', quantity: 12 },
      { name: 'Helium Isotopes', quantity: 1 },
    ]);
  });

  it('物品栏带体积列时仍取第 2 列数量，不被体积列覆盖', () => {
    expect(
      items(
        [
          'Large Shield Extender II\t3\tShield Extender\tModule\tMedium\t10 m3\t45 m3\t5\t2',
          'Warrior II\t10\tCombat Drone\tDrone\t\t5 m3\t50 m3\t5\t2',
          'Tritanium\t5000\tMineral\tMaterial\t\t0.01 m3\t50 m3\t0\t1',
          '200mm AutoCannon I\t1\tProjectile Weapon\tModule\tSmall\tHigh\t5 m3\t1',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Large Shield Extender II', quantity: 3 },
      { name: 'Warrior II', quantity: 10 },
      { name: 'Tritanium', quantity: 5000 },
      { name: '200mm AutoCannon I', quantity: 1 },
    ]);
    expect(
      items(
        [
          'Hammerhead II\t5\tCombat Drone\tDrone\t\t\t50 m3',
          'Sleeper Data Library\t1080\tSleeper Components\t\t\t10.82 m3',
          '200mm AutoCannon I\t1\tProjectile Weapon\tModule\tSmall\tHigh\t5 m3\t1',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Hammerhead II', quantity: 5 },
      { name: 'Sleeper Data Library', quantity: 1080 },
      { name: '200mm AutoCannon I', quantity: 1 },
    ]);
  });

  it('认不出的日期行和工业分组行不计入物品', () => {
    expect(
      items(
        [
          'Components\t\t\t\t',
          'Item\tRequired\tAvailable\tEst. Unit price\ttypeID',
          'Plasma Thruster\t30\t0\t75199.17\t11530',
          '2014.01.04 05:49:31\tMarket Escrow\t-251.00 ISK\t325.22 ISK\tMarket escrow authorized by: Me',
          '2014.01.04 06:00\tUnknown change\tfoo\tbar',
        ].join('\n'),
      ),
    ).toEqual([{ name: 'Plasma Thruster', quantity: 30 }]);
  });

  it('资产与合同：空格/nbsp 千分位与星号名称', () => {
    expect(
      items(
        [
          'Mexallon\t1\u00a0667\u00a0487\tMineral\t\t\t16\u00a0674,87 m3\t128\u00a0696\u00a0646,66 ISK',
          'Evaporite Deposits\t1 452\tMoon Materials\t\t\t72,60 м^3\t7 533 164,76 ISK',
          "Sleeper Data Library\t1'080",
          'Hornet EC-300*\t10\tДрон электронного противодействия*\tДрон*\tОтсек для дронов',
        ].join('\n'),
      ),
    ).toEqual([
      { name: 'Mexallon', quantity: 1667487 },
      { name: 'Evaporite Deposits', quantity: 1452 },
      { name: 'Sleeper Data Library', quantity: 1080 },
      { name: 'Hornet EC-300', quantity: 10 },
    ]);
  });
});
