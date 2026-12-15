/**
 * 粘贴格式测试：样例输入与期望物品移植自 go-evepraisal 的 `parsers/*_test.go`
 * （https://github.com/evepraisal/go-evepraisal ，MIT 许可，Copyright (c) 2017 Kevin McDonald）。
 *
 * 期望只保留「物品名 → 数量」：它们的期望结构里玩家名、配装名、公司名、位置等不是物品，已去掉；
 * 配装 / EFT 里的舰船本身算一件物品（我们要给它估价）。
 * 有意与 go-evepraisal 不同的地方写在 `EXPECTED_OVERRIDES` 里，并说明原因。
 *
 * 名称匹配用测试自带的名称表（该样例的期望物品名），与真实名称索引无关；
 * 蓝图副本用 `名称\u0000bpc运行数` 做键。
 */
import { describe, expect, it } from 'vitest';
import { parseLines } from '../parse';
import { resolveLines } from '../resolve';

type ExpectedItem = [name: string, quantity: number, tag?: string];

interface Case {
  group: string;
  description: string;
  input: string;
  items: ExpectedItem[];
}

const CASES: Case[] = [
  {
    group: 'assets',
    description: 'Simple',
    input: 'Hurricane\t1\tCombat Battlecruiser',
    items: [['Hurricane', 1]],
  },
  {
    group: 'assets',
    description: 'Typical',
    input:
      '720mm Gallium Cannon\t1\tProjectile Weapon\tMedium\tHigh\t10 m3\r\nDamage Control II\t1\tDamage Control\t\tLow\t5 m3\r\nExperimental 10MN Microwarpdrive I\t1\tPropulsion Module\t\tMedium\t10 m3',
    items: [
      ['720mm Gallium Cannon', 1],
      ['Damage Control II', 1],
      ['Experimental 10MN Microwarpdrive I', 1],
    ],
  },
  {
    group: 'assets',
    description: 'Full',
    input:
      '200mm AutoCannon I\t1\tProjectile Weapon\tModule\tSmall\tHigh\t5 m3\t1\r\n10MN Afterburner II\t1\tPropulsion Module\tModule\tMedium\t5 m3\t5\t2\r\nWarrior II\t9',
    items: [
      ['10MN Afterburner II', 1],
      ['200mm AutoCannon I', 1],
      ['Warrior II', 9],
    ],
  },
  {
    group: 'assets',
    description: 'With Volumes',
    input: 'Sleeper Data Library\t1080\tSleeper Components\t\t\t10.82 m3',
    items: [['Sleeper Data Library', 1080]],
  },
  {
    group: 'assets',
    description: 'With thousands separators',
    input:
      "Sleeper Data Library\t1,080\r\nSleeper Data Library\t1'080\r\nSleeper Data Library\t1.080",
    items: [['Sleeper Data Library', 3240]],
  },
  {
    group: 'assets',
    description: 'With empty quantity',
    input: 'Sleeper Data Library\t',
    items: [['Sleeper Data Library', 1]],
  },
  {
    group: 'assets',
    description: 'With asterisk',
    input: 'Armor Plates*\t477\tGeborgene Materialien*',
    items: [['Armor Plates', 477]],
  },
  {
    group: 'assets',
    description: 'With spaces in numbers',
    input: 'Robotics\t741\tSpecialized Commodities\t\t\t4 446 m3\t76 705 081,83 ISK',
    items: [['Robotics', 741]],
  },
  {
    group: 'assets',
    description: "With 'spaces' in numbers",
    input:
      "Guardian Angels 'Advanced' Cerebral Accelerator\t1\tBooster\t\t10\t1 m3\t37 805 997.92 ISK",
    items: [["Guardian Angels 'Advanced' Cerebral Accelerator", 1]],
  },
  {
    group: 'assets',
    description: "With 'spaces' in numbers 2",
    input: 'Mexallon\t1 667 487\tMineral\t\t\t16 674,87 m3\t128 696 646,66 ISK',
    items: [['Mexallon', 1667487]],
  },
  {
    group: 'assets',
    description: 'm^3',
    input: 'Evaporite Deposits\t1 452\tMoon Materials\t\t\t72,60 м^3\t7 533 164,76 ISK',
    items: [['Evaporite Deposits', 1452]],
  },
  {
    group: 'cargo_scan',
    description: 'Simple',
    input: '1 Minmatar Shuttle\r\n2 Gallente Shuttle',
    items: [
      ['Gallente Shuttle', 2],
      ['Minmatar Shuttle', 1],
    ],
  },
  {
    group: 'cargo_scan',
    description: 'Prefixed with new line',
    input: '\r\n\r\n1 Minmatar Shuttle\r\n\r\n',
    items: [['Minmatar Shuttle', 1]],
  },
  {
    group: 'cargo_scan',
    description: 'BPO',
    input: '10 Plagioclase Mining Crystal I Blueprint (Original)',
    items: [['Plagioclase Mining Crystal I Blueprint', 10]],
  },
  {
    group: 'cargo_scan',
    description: 'BPC',
    input: '10 Plagioclase Mining Crystal I Blueprint (Copy)',
    items: [['Plagioclase Mining Crystal I Blueprint', 10, 'bpc']],
  },
  {
    group: 'cargo_scan',
    description: 'Single quote for thousands separators',
    input: "12'000 Tengu",
    items: [['Tengu', 12000]],
  },
  {
    group: 'cargo_scan',
    description: 'Duplicates',
    input: '1 Tengu\r\n2 Tengu',
    items: [['Tengu', 3]],
  },
  {
    group: 'compare',
    description: 'Simple',
    input:
      "Small Armor Repairer I\tTech I\t40 GJ\t5 MW\t5 tf\t6.00 s\t69 HP\tLevel 0\r\nSmall Armor Repairer II\tTech II\t40 GJ\t6 MW\t6 tf\t6.00 s\t92 HP\tLevel 5\r\n'Gorget' Small Armor Repairer I\tStoryline\t40 GJ\t5 MW\t4 tf\t6.00 s\t92 HP\tLevel 6\r\nRepublic Fleet Small Armor Repairer\tFaction\t36 GJ\t5 MW\t4 tf\t6.00 s\t83 HP\tLevel 7\r\nCentii C-Type Small Armor Repairer\tDeadspace\t45 GJ\t5 MW\t4 tf\t6.00 s\t114 HP\tLevel 11",
    items: [
      ["'Gorget' Small Armor Repairer I", 1],
      ['Centii C-Type Small Armor Repairer', 1],
      ['Republic Fleet Small Armor Repairer', 1],
      ['Small Armor Repairer II', 1],
      ['Small Armor Repairer I', 1],
    ],
  },
  {
    group: 'contract',
    description: 'Simple',
    input: 'Rokh\t1\tBattleship\tShip\t',
    items: [['Rokh', 1]],
  },
  {
    group: 'contract',
    description: 'Fitted',
    input:
      'Rokh\t1\tBattleship\tShip\t\r\nLarge Core Defense Field Extender I\t1\tRig Shield\tModule\tFitted',
    items: [
      ['Large Core Defense Field Extender I', 1],
      ['Rokh', 1],
    ],
  },
  {
    group: 'contract',
    description: 'Damaged',
    input:
      'Rokh\t1\tBattleship\tShip\t\r\nScorch M\t1\tAdvanced Pulse Laser Crystal\tCharge\tFitted 72% damaged\r\nScorch L\t2\tAdvanced Pulse Laser Crystal\tCharge\t 1% damaged',
    items: [
      ['Rokh', 1],
      ['Scorch L', 2],
      ['Scorch M', 1],
    ],
  },
  {
    group: 'contract',
    description: 'Grouped',
    input:
      'Scorch M\t1\tAdvanced Pulse Laser Crystal\tCharge\tFitted 72% damaged\r\nScorch M\t1\tAdvanced Pulse Laser Crystal\tCharge\tFitted 72% damaged\r\nScorch M\t2\tAdvanced Pulse Laser Crystal\tCharge\tFitted 72% damaged\r\nScorch M\t3\tAdvanced Pulse Laser Crystal\tCharge\tFitted 72% damaged',
    items: [['Scorch M', 7]],
  },
  {
    group: 'contract',
    description: 'BPC',
    input:
      'Armageddon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY - Runs: 9 - Material Level: 29 - Productivity Level: 0\r\nTyphoon Blueprint\t1\tBattleship Blueprint\tBlueprint\tBLUEPRINT COPY',
    items: [
      ['Armageddon Blueprint', 1, 'bpc9'],
      ['Typhoon Blueprint', 1, 'bpc1'],
    ],
  },
  {
    group: 'contract',
    description: 'Over 9000',
    input: '425mm Railgun I\t9000\tHybrid Weapon',
    items: [['425mm Railgun I', 9000]],
  },
  {
    group: 'contract',
    description: 'Nothing but ship (fail)',
    input: 'Rokh',
    items: [],
  },
  {
    group: 'contract',
    description: 'Single-quote comma separator',
    input: "Rokh\t12'000\tBattleship\tShip\t",
    items: [['Rokh', 12000]],
  },
  {
    group: 'contract',
    description: 'Russian with asterisks',
    input:
      'Hornet EC-300*\t10\tДрон электронного противодействия*\tДрон*\tОтсек для дронов\r\n Hornet EC-300*\t10\tДрон электронного противодействия*\tДрон*\tОтсек для дронов\r\n Praetor II*\t1\tБоевой дрон*\tДрон*\tОтсек для дронов',
    items: [
      ['Hornet EC-300', 20],
      ['Praetor II', 1],
    ],
  },
  {
    group: 'contract',
    description: 'With spaces for separator',
    input: 'Zydrine\t10 102\tMineral\tMaterial\t',
    items: [['Zydrine', 10102]],
  },
  {
    group: 'contract',
    description: 'Item exchange',
    input: 'Zircon x 21163 (Item Exchange) ',
    items: [['Zircon', 21163]],
  },
  {
    group: 'contract',
    description: 'German thousands separator',
    input: 'Chiral Structures*\t8’865\tGrundlegende Güter – Rang 1*\tPlanetarische Güter*\t',
    items: [['Chiral Structures', 8865]],
  },
  {
    group: 'dscan',
    description: 'Simple',
    input:
      "+\tNoctis\t3,225 m\r\n+\tThrasher\t12 km\r\nsome dude's Stabber Fleet Issue\tStabber Fleet Issue\t-\r\nWreck\tTayra\t82 km",
    items: [
      ['Noctis', 1],
      ['Stabber Fleet Issue', 1],
      ['Tayra', 1],
      ['Thrasher', 1],
    ],
  },
  {
    group: 'dscan',
    description: 'non-breakable space in distance',
    input: 'test\tNoctis\t3 225 m',
    items: [['Noctis', 1]],
  },
  {
    group: 'dscan',
    description: "that's no moon!",
    input: 'Otanuomi V - Moon 11\tMoon\t10.4 AU',
    items: [['Moon', 1]],
  },
  {
    group: 'eft',
    description: 'Basic',
    input:
      '[Rifter, Fleet Tackle]\r\nNanofiber Internal Structure I\r\nNanofiber Internal Structure I\r\nOverdrive Injector System I\r\nStasis Webifier I\r\nWarp Disruptor I\r\n1MN Microwarpdrive I\r\n200mm AutoCannon I, EMP S\r\n200mm AutoCannon I, EMP S\r\n200mm AutoCannon I, EMP S\r\n[empty high slot]\r\n[Empty High slot]\r\nGarde I x5',
    items: [
      ['1MN Microwarpdrive I', 1],
      ['200mm AutoCannon I', 3],
      ['EMP S', 3],
      ['Garde I', 5],
      ['Nanofiber Internal Structure I', 2],
      ['Overdrive Injector System I', 1],
      ['Stasis Webifier I', 1],
      ['Warp Disruptor I', 1],
      ['Rifter', 1],
    ],
  },
  {
    group: 'eft',
    description: 'Basic',
    input:
      "[Apocalypse, Pimpin' Sniper Fit]\r\nHeat Sink II\r\nHeat Sink II\r\nHeat Sink II\r\nTracking Enhancer II\r\nTracking Enhancer II\r\nReactor Control Unit II\r\nBeta Reactor Control: Reaction Control I\r\n\r\n100MN Microwarpdrive I\r\nSensor Booster II, Targeting Range Script\r\nSensor Booster II, Targeting Range Script\r\nF-90 Positional Sensor Subroutines\r\n\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L\r\nTachyon Beam Laser II, Aurora L",
    items: [
      ['100MN Microwarpdrive I', 1],
      ['Aurora L', 8],
      ['Beta Reactor Control: Reaction Control I', 1],
      ['F-90 Positional Sensor Subroutines', 1],
      ['Heat Sink II', 3],
      ['Reactor Control Unit II', 1],
      ['Sensor Booster II', 2],
      ['Tachyon Beam Laser II', 8],
      ['Targeting Range Script', 2],
      ['Tracking Enhancer II', 2],
      ['Apocalypse', 1],
    ],
  },
  {
    group: 'eft',
    description: 'Basic',
    input: '[Rifter,test]',
    items: [['Rifter', 1]],
  },
  {
    group: 'eft',
    description: 'With Ammo (Issue 30)',
    input: '[Phoenix, Fitting Name]\r\n\r\nXL Torpedo Launcher I,Guristas Mjolnir XL Torpedo',
    items: [
      ['Guristas Mjolnir XL Torpedo', 1],
      ['XL Torpedo Launcher I', 1],
      ['Phoenix', 1],
    ],
  },
  {
    group: 'fitting',
    description: 'Basic',
    input:
      'High power\r\n5x Heavy Missile Launcher II\r\nMedium power\r\n1x Large Shield Extender II\r\n1x Dread Guristas EM Ward Amplifier\r\n1x Domination 100MN Afterburner\r\n1x Phased Muon Sensor Disruptor I\r\n2x Adaptive Invulnerability Field II\r\nLow power\r\nLow power\r\n1x Damage Control II\r\n1x Reactor Control Unit II\r\n3x Ballistic Control System II\r\nRig Slot\r\n1x Medium Ancillary Current Router I\r\n2x Medium Core Defense Field Extender I\r\nSub System\r\n1x Tengu Offensive - Accelerated Ejection Bay\r\n1x Tengu Propulsion - Fuel Catalyst\r\n1x Tengu Defensive - Supplemental Screening\r\n1x Tengu Electronics - Dissolution Sequencer\r\n1x Tengu Engineering - Capacitor Regeneration Matrix\r\nCharges\r\n8,718x Caldari Navy Scourge Heavy Missile\r\n1x Targeting Range Dampening Script\r\nDrones\r\n12 Warrior II\r\nFuel\r\nHelium Isotopes',
    items: [
      ['Adaptive Invulnerability Field II', 2],
      ['Ballistic Control System II', 3],
      ['Caldari Navy Scourge Heavy Missile', 8718],
      ['Damage Control II', 1],
      ['Domination 100MN Afterburner', 1],
      ['Dread Guristas EM Ward Amplifier', 1],
      ['Heavy Missile Launcher II', 5],
      ['Helium Isotopes', 1],
      ['Large Shield Extender II', 1],
      ['Medium Ancillary Current Router I', 1],
      ['Medium Core Defense Field Extender I', 2],
      ['Phased Muon Sensor Disruptor I', 1],
      ['Reactor Control Unit II', 1],
      ['Targeting Range Dampening Script', 1],
      ['Tengu Defensive - Supplemental Screening', 1],
      ['Tengu Electronics - Dissolution Sequencer', 1],
      ['Tengu Engineering - Capacitor Regeneration Matrix', 1],
      ['Tengu Offensive - Accelerated Ejection Bay', 1],
      ['Tengu Propulsion - Fuel Catalyst', 1],
      ['Warrior II', 12],
    ],
  },
  {
    group: 'industry',
    description: 'Basic',
    input:
      'Tritanium (4662 Units)\r\nPyerite (1857 Units)\r\nMexallon (1027 Units)\r\nIsogen (44 Units)\r\nNocxium (51 Units)',
    items: [
      ['Isogen', 44],
      ['Mexallon', 1027],
      ['Nocxium', 51],
      ['Pyerite', 1857],
      ['Tritanium', 4662],
    ],
  },
  {
    group: 'industry',
    description: 'One unit',
    input: 'Strontuim Clathrates (1 Unit)',
    items: [['Strontuim Clathrates', 1]],
  },
  {
    group: 'industry',
    description: 'Blueprint Tab',
    input:
      "Cap Booster 3200 Blueprint\t10\t0\t-1\t2\tNU4-2G - Writer's Workshop\tItem hangar\tCapacitor Booster Charge\r\nDeflection Shield Emitter Blueprint\t10\t20\t-1\t0\tNU4-2G - Writer's Workshop\tItem hangar\tConstruction Components\r\nVictorieux Luxury Yacht Blueprint\t0\t0\t1\tCruiser\r\n2 x Medium Warhead Rigor Catalyst I Blueprint\t0\t0\t-1\t3\tNU4-2G - Writer's Workshop\tItem hangar\tRig Launcher",
    items: [
      ['Cap Booster 3200 Blueprint', 1, 'bpc2'],
      ['Deflection Shield Emitter Blueprint', 1],
      ['Medium Warhead Rigor Catalyst I Blueprint', 2, 'bpc3'],
      ['Victorieux Luxury Yacht Blueprint', 1, 'bpc1'],
    ],
  },
  {
    group: 'industry',
    description: 'Copy Material Information',
    input:
      'Components\t\t\t\t\r\nItem\tRequired\tAvailable\tEst. Unit price\ttypeID\r\nPlasma Thruster\t30\t0\t75199.17\t11530\r\nFernite Carbide Composite Armor Plate\t294\t0\t14872.75\t11542\r\n\r\nMinerals\t\t\t\t\r\nItem\tRequired\tAvailable\tEst. Unit price\ttypeID\r\nMorphite\t38\t0\t10558.3\t11399\r\n\r\nPlanetary materials\t\t\t\t\r\nItem\tRequired\tAvailable\tEst. Unit price\ttypeID\r\nConstruction Blocks\t30\t0\t11551.94\t3828\r\n\r\nItems\t\t\t\t\r\nItem\tRequired\tAvailable\tEst. Unit price\ttypeID\r\nBreacher\t1\t0\t393441.48\t598\r\nR.A.M.- Starship Tech\t3\t0\t314.02\t11478',
    items: [
      ['Breacher', 1],
      ['Construction Blocks', 30],
      ['Fernite Carbide Composite Armor Plate', 294],
      ['Morphite', 38],
      ['Plasma Thruster', 30],
      ['R.A.M.- Starship Tech', 3],
    ],
  },
  {
    group: 'industry',
    description: 'Copy Material Information (datacores)',
    input:
      'Datacores\t\t\t\t\r\nItem\tRequired\tAvailable\tEst. Unit price\ttypeID\r\nDatacore - Mechanical Engineering\t60\t0\t43694.05\t20424\r\nDatacore - Minmatar Starship Engineering\t60\t0\t93418.68\t20172\r\n\r\nOptional items\t\t\t\t\r\nItem\tRequired\tAvailable\tEst. Unit price\ttypeID\r\nNo item selected\t\t\t\t',
    items: [
      ['Datacore - Mechanical Engineering', 60],
      ['Datacore - Minmatar Starship Engineering', 60],
    ],
  },
  {
    group: 'killmail',
    description: 'Basic',
    input:
      "2013.06.15 17:28:00\r\n\r\nVictim: Some poor victim\r\nCorp: Victim's Corp Name\r\nAlliance: Victim's Alliance Name\r\nFaction: Unknown\r\nDestroyed: Scimitar\r\nSystem: Jita\r\nSecurity: 0.9\r\nDamage Taken: 14194\r\n\r\nInvolved parties:\r\n\r\nName: Ganker Name (laid the final blow)\r\nSecurity: -1.00\r\nCorp: Ganker Corp\r\nAlliance: Ganker Alliance\r\nFaction: Unknown\r\nShip: Apocalypse Navy Issue\r\nWeapon: Mega Pulse Laser II\r\nDamage Done: 14194\r\n\r\nName: Ganker Name2\r\nSecurity: -10.00\r\nCorp: Ganker Corp\r\nAlliance: Ganker Alliance\r\nFaction: Unknown\r\nShip: Rifter\r\nWeapon: Some tiny little gun\r\nDamage Done: 0\r\n\r\nDestroyed items:\r\n\r\nMedium Armor Maintenance Bot I, Qty: 3 (Drone Bay)\r\nTengu Engineering - Capacitor Regeneration Matrix\r\nPower Diagnostic System II (Cargo)\r\n\r\nDropped items:\r\n\r\nWarrior II (Drone Bay)",
    items: [
      ['Medium Armor Maintenance Bot I', 3],
      ['Tengu Engineering - Capacitor Regeneration Matrix', 1],
      ['Power Diagnostic System II', 1],
      ['Warrior II', 1],
    ],
  },
  {
    group: 'killmail',
    description: 'Empty String',
    input: '',
    items: [],
  },
  {
    group: 'killmail',
    description: 'Truncated',
    input:
      "2013.06.15 17:28:00\r\nVictim: Some poor victim\r\nCorp: Victim's Corp Name\r\nDamage Taken",
    items: [],
  },
  {
    group: 'killmail',
    description: 'Short',
    input: '2013.06.15 17:28:00\r\n\r\nVictim: Some poor victim',
    items: [],
  },
  {
    group: 'listing',
    description: 'No quantity',
    input: 'Minmatar Shuttle',
    items: [['Minmatar Shuttle', 1]],
  },
  {
    group: 'listing',
    description: 'quantity prefixed with x',
    input: '10x Minmatar Shuttle',
    items: [['Minmatar Shuttle', 10]],
  },
  {
    group: 'listing',
    description: 'quantity postfixed',
    input: 'Heavy Assault Missile Launcher II 10',
    items: [['Heavy Assault Missile Launcher II', 10]],
  },
  {
    group: 'listing',
    description: 'with thousands separators',
    input:
      "9'584'701 x Tritanium\r\nTritanium 9'584'702\r\nTritanium x 9'584'703\r\n9,584,704 x Tritanium",
    items: [['Tritanium', 38338810]],
  },
  {
    group: 'listing',
    description: 'with whitespace',
    input: ' Tritanium\r\n Tritanium\r\nTritanium ',
    items: [['Tritanium', 3]],
  },
  {
    group: 'listing',
    description: 'with capital x',
    input: 'Tritanium x 1\r\nTritanium X 1',
    items: [['Tritanium', 2]],
  },
  {
    group: 'listing',
    description: 'with starting whitespace',
    input:
      ' 450\t125mm Railgun I\r\n 150\tGriffin\r\n 150\tMaulus\r\n 300\tScan Resolution Dampening Script\r\n 150\tSignal Distortion Amplifier I\r\n 150\tSmall Shield Extender I\r\n 600\tStasis Webifier I\r\n 300\tTargeting Range Dampening Script\r\n 300\tTracking Speed Disruption Script\r\n1200\tWarrior I',
    items: [
      ['125mm Railgun I', 450],
      ['Griffin', 150],
      ['Maulus', 150],
      ['Scan Resolution Dampening Script', 300],
      ['Signal Distortion Amplifier I', 150],
      ['Small Shield Extender I', 150],
      ['Stasis Webifier I', 600],
      ['Targeting Range Dampening Script', 300],
      ['Tracking Speed Disruption Script', 300],
      ['Warrior I', 1200],
    ],
  },
  {
    group: 'listing',
    description: 'quantities with a decimal, for some reason',
    input: '123.12\tGriffin\r\n456.3\tMaulus',
    items: [
      ['Griffin', 123],
      ['Maulus', 456],
    ],
  },
  {
    group: 'listing',
    description: 'with ending whitespace',
    input: 'Compressed Iridescent Gneiss x 109 ',
    items: [['Compressed Iridescent Gneiss', 109]],
  },
  {
    group: 'listing',
    description: 'with beginning whitespace',
    input:
      '1865 Compressed Glossy Scordite\r\n 105 Compressed Brilliant Gneiss\r\n  27 Compressed Jet Ochre',
    items: [
      ['Compressed Brilliant Gneiss', 105],
      ['Compressed Glossy Scordite', 1865],
      ['Compressed Jet Ochre', 27],
    ],
  },
  {
    group: 'listing',
    description: 'Singularity Radiation Convertor',
    input: '2  Singularity Radiation Convertor',
    items: [['Singularity Radiation Convertor', 2]],
  },
  {
    group: 'listing',
    description: 'With colon after item name',
    input: 'Tritanium: 53333',
    items: [['Tritanium', 53333]],
  },
  {
    group: 'loot_history',
    description: 'Simple',
    input: '03:21:19 Some dude has looted 5 x Garde II',
    items: [['Garde II', 5]],
  },
  {
    group: 'loot_history',
    description: 'Duplicate entry except for time',
    input:
      '03:21:19 Some dude has looted 5 x Garde II\r\n04:22:20 Some dude has looted 5 x Garde II',
    items: [['Garde II', 10]],
  },
  {
    group: 'loot_history',
    description: 'Thousands Separator',
    input: "03:21:19 A cool dude has looted 5'000 x Garde II",
    items: [['Garde II', 5000]],
  },
  {
    group: 'loot_history',
    description: 'Alternative number format',
    input: '17:07:32 Nathan Ohmiras has looted 34 016 x Viscous Pyroxeres',
    items: [['Viscous Pyroxeres', 34016]],
  },
  {
    group: 'loot_history',
    description: 'issue 75',
    input:
      "Time\tCharacter\tItem Type\tQuantity\tItem Group\r\n2018.06.23 00:19\tKado Vargadana\t5MN Quad LiF Restrained Microwarpdrive\t1\tPropulsion Module\t\r\n2018.06.23 00:19\tKado Vargadana\tFaint Epsilon Scoped Warp Scrambler\t1\tWarp Scrambler\t\r\n2018.06.23 00:19\tKado Vargadana\tX5 Enduring Stasis Webifier\t1\tStasis Web\t\r\n2018.06.23 00:19\tKado Vargadana\t'Refuge' Adaptive Nano Plating I\t1\tArmor Coating\t\r\n2018.06.23 00:19\tKado Vargadana\tAnode Light Electron Particle Cannon I\t1\tHybrid Weapon\t",
    items: [
      ["'Refuge' Adaptive Nano Plating I", 1],
      ['5MN Quad LiF Restrained Microwarpdrive', 1],
      ['Anode Light Electron Particle Cannon I', 1],
      ['Faint Epsilon Scoped Warp Scrambler', 1],
      ['X5 Enduring Stasis Webifier', 1],
    ],
  },
  {
    group: 'mining_ledger',
    description: 'Example',
    input:
      '2018.03.01\t Bright Spodumain\t24,993\t399,888 m³\t33,796,534 ISK\tQ-02UL\r\n2018.03.01\t Gleaming Spodumain\t15,926\t254,816 m³\t19,282,085 ISK\t7UTB-F\r\n2018.03.02\t Gleaming Spodumain\t3,393\t54,288 m³\t4,108,006 ISK\t7UTB-F\r\n2018.03.02\t Gneiss\t48,000\t240,000 m³\t53,464,799 ISK\t31X-RE',
    items: [
      ['Bright Spodumain', 24993],
      ['Gleaming Spodumain', 19319],
      ['Gneiss', 48000],
    ],
  },
  {
    group: 'moon_ledger',
    description: 'Example',
    input:
      '2019.01.19\tCorp name\tminer 1\tYtterbite\t8,625\t86,250 m³\t70,377,757 ISK\r\n2019.01.19\tCorp name\tminer 1\tBountiful Ytterbite\t2,940\t29,400 m³\t38,004,556 ISK\r\n2019.01.19\tCorp name\tminer 2\tYtterbite\t7,667\t76,670 m³\t62,560,726 ISK\r\n2019.01.19\tCorp name\tminer 2\tBountiful Ytterbite\t612\t6,120 m³\t7,911,152 ISK',
    items: [
      ['Bountiful Ytterbite', 3552],
      ['Ytterbite', 16292],
    ],
  },
  {
    group: 'moon_ledger',
    description: 'Example using copy to clipboard button',
    input:
      'Timestamp\tCorporation\tPilot\tOre Type\tQuantity\tVolume\tEst. Price\tOre TypeID\tSolarSystemID\r\n2019.01.19\tCorp Name\tminer 1\tYtterbite\t8625\t86250\t70377757\t45513\t30003687\r\n2019.01.19\tCorp Name\tminer 1\tBountiful Ytterbite\t2940\t29400.0\t38004556\t46318\t30003687\r\n2019.01.19\tCorp Name\tminer 2\tYtterbite\t7667\t76670\t62560726\t45513\t30003687\r\n2019.01.19\tCorp Name\tminer 2\tBountiful Ytterbite\t612\t6120.0\t7911152\t46318\t30003687',
    items: [
      ['Bountiful Ytterbite', 3552],
      ['Ytterbite', 16292],
    ],
  },
  {
    group: 'pi',
    description: 'Routable',
    input: '331.0\tAqueous Liquids\tNot routed\r\n331\tAqueous Liquids\tRouted',
    items: [['Aqueous Liquids', 662]],
  },
  {
    group: 'pi',
    description: 'Quantities as floats',
    input: '\tAqueous Liquids\t305.0\t3.05',
    items: [['Aqueous Liquids', 305]],
  },
  {
    group: 'pi',
    description: 'Short format',
    input: '\tAqueous Liquids\t205.0',
    items: [['Aqueous Liquids', 205]],
  },
  {
    group: 'pi',
    description: 'PI New',
    input: '\tReactive Metals\t27080.0\t10290.4 m3',
    items: [['Reactive Metals', 27080]],
  },
  {
    group: 'survey_scanner',
    description: 'Basic',
    input:
      'Pyroxeres\t1,919\t5,842 m\r\nPyroxeres\t11,595\t7,180 m\r\nPyroxeres\t5,414\t6,134 m\r\nScordite\r\nVeldspar\r\nVeldspar\t10\t12 km\r\nVeldspar\t26,644\t6,115 m\r\nVeldspar\t26,935\t12 km',
    items: [
      ['Pyroxeres', 18928],
      ['Veldspar', 53589],
    ],
  },
  {
    group: 'view_contents',
    description: 'Routable',
    input:
      '1600mm Reinforced Steel Plates II\tArmor Reinforcer\tLow Slot\t1\r\n100MN Microwarpdrive II\tPropulsion Module\tMedium Slot\t1\r\nBouncer II\tCombat Drone\tDrone Bay\t1\r\nBouncer II\tCombat Drone\tDrone Bay\t1\r\nNitrogen Isotopes\tIce Product\tFuel Bay\t20000\r\nDrone Link Augmentor II\tDrone Control Range Module\tHigh Slot\t1\r\nLarge Micro Jump Drive\tMicro Jump Drive\tCargo Hold\t1\r\nTengu Defensive - Adaptive Shielding\tDefensive Systems\tSubsystem\t1\r\nLarge Trimark Armor Pump I\tRig Armor\tRig Slot\t1\r\nMedium Electrochemical Capacitor Booster I\tCapacitor Booster\tMedium Slot\t1\r\nGiant Secure Container\tSecure Cargo Container\t\t1',
    items: [
      ['100MN Microwarpdrive II', 1],
      ['1600mm Reinforced Steel Plates II', 1],
      ['Bouncer II', 2],
      ['Drone Link Augmentor II', 1],
      ['Giant Secure Container', 1],
      ['Large Micro Jump Drive', 1],
      ['Large Trimark Armor Pump I', 1],
      ['Medium Electrochemical Capacitor Booster I', 1],
      ['Nitrogen Isotopes', 20000],
      ['Tengu Defensive - Adaptive Shielding', 1],
    ],
  },
  {
    group: 'view_contents',
    description: 'Routable',
    input:
      "Festival Launcher\tFestival Launcher\t1\r\nFestival Launcher\tFestival Launcher\t1\r\nHornet EC-300\tElectronic Warfare Drone\t50\r\nMen's 'Esquire' Coat (red/gold)\tOuter\t1",
    items: [
      ['Festival Launcher', 2],
      ['Hornet EC-300', 50],
      ["Men's 'Esquire' Coat (red/gold)", 1],
    ],
  },
  {
    group: 'view_contents',
    description: 'Ore Hold - Issue #28',
    input: 'Compressed Vivid Hemorphite\tHemorphite\tOre Hold\t51',
    items: [['Compressed Vivid Hemorphite', 51]],
  },
  {
    group: 'view_contents',
    description: 'Fighters - Issue #94',
    input: 'Einherji II\tLight Fighter\tFighter Bay\t27',
    items: [['Einherji II', 27]],
  },
  {
    group: 'view_contents',
    description: 'Planetray Commodieties Hold',
    input: 'Transmitter\tRefined Commodities - Tier 2\tPlanetary Commodities Hold\t5605',
    items: [['Transmitter', 5605]],
  },
  {
    group: 'wallet',
    description: 'With transaction',
    input:
      '2014.01.04 05:49:31\tMarket Escrow\t-251.00 ISK\t325.22 ISK\tMarket escrow authorized by: Me',
    items: [],
  },
  {
    group: 'wallet',
    description: 'With itemized transaction',
    input:
      '2014.01.04 16:08\tStorm Command Center\t200,000.00 ISK\t1\t-200,000.00 ISK\tISK\tlady scarlette\tOtanuomi IV - Moon 4 - Ishukone Corporation Factory',
    items: [['Storm Command Center', 1]],
  },
  {
    group: 'wallet',
    description: 'With itemized transaction 2',
    input:
      "2014.12.19 20:04\tMedium Core Defense Capacitor Safeguard II\t7'999'996.10 ISK\t1\t7'999'996.10 ISK\tISK\tOrmand Ishikela\tJita IV - Moon 4 - Caldari Navy Assembly Plant",
    items: [['Medium Core Defense Capacitor Safeguard II', 1]],
  },
];

/** 与 go-evepraisal 的期望有意不同的样例：键为「分组:序号」（序号从 0 起，按分组内出现的顺序） */
const EXPECTED_OVERRIDES: Record<string, { items: ExpectedItem[]; reason: string }> = {};

const keyOf = (name: string, tag?: string) => (tag ? `${name}\u0000${tag}` : name);

const run = async (input: string, known: string[]) => {
  const ids = new Map(known.map((name, index) => [name.toLowerCase(), index + 1]));
  const names = new Map(
    [...ids].map(([name, id]) => [id, known.find((entry) => entry.toLowerCase() === name)!]),
  );
  const { lines } = parseLines(input);
  const { items, unrecognized } = await resolveLines(lines, async (name) =>
    ids.get(name.toLowerCase()),
  );
  const total: Record<string, number> = {};
  for (const item of items) {
    const tag = item.bpc ? `bpc${item.bpcRuns ?? ''}` : undefined;
    const key = keyOf(names.get(item.typeID)!, tag);
    total[key] = (total[key] ?? 0) + item.quantity;
  }
  return { total, unrecognized };
};

const indexInGroup = new Map<string, number>();

describe('go-evepraisal 样例（移植）', () => {
  for (const sample of CASES) {
    const index = indexInGroup.get(sample.group) ?? 0;
    indexInGroup.set(sample.group, index + 1);
    const id = `${sample.group}:${index}`;
    it(`${id} ${sample.description}`, async () => {
      const expected = EXPECTED_OVERRIDES[id]?.items ?? sample.items;
      const known = expected.map(([name]) => name);
      const { total } = await run(sample.input, known);
      const want: Record<string, number> = {};
      for (const [name, quantity, tag] of expected) {
        want[keyOf(name, tag)] = (want[keyOf(name, tag)] ?? 0) + quantity;
      }
      expect(total).toEqual(want);
    });
  }
});
