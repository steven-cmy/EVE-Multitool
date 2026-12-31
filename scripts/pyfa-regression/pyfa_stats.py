"""用 PyFa 的计算核心（不开界面）给对拍用例算出标准答案。

用法：python pyfa_stats.py <PyFa 源码目录> <cases.json> <out.json>

cases.json：[{id, eft, cfg}]，cfg 的字段：
  seed            随机种子（模块状态、技能、无人机数量、增效剂副作用用它抽）
  damage          [电磁, 热能, 动能, 爆炸]
  states          'max'（全部开到激活）或 'random'（离线 / 在线 / 激活 / 超载随机；改装件不动）
  skills          'all5' | 'all4' | 'all3' | 'random'
  security        角色安全等级
  implants        [typeID]
  boosters        [{name, side: 'none'|'all'|'random'}]（不是增效剂的会被忽略）
  drones          'max' | 'random'
  mode            T3D 形态序号（None 不设）
  environment     [typeID]，环境效果（虫洞、深渊天气、风暴等），和在 PyFa 里添加环境效果相同
  links           [{type, strength, mindlink}]，PyFa 的通用指挥加成
  boosters_fits   [eft]，提供指挥加成的装配（全 5 技能，模块全部激活）
cases.json 也可以是 {cases, graphs}：graphs 是伤害图的取点，见 graph_values；输出相应变成 {cases, graphs}。
输出里带上 PyFa 实际采用的所有条件（模块状态、技能、植入体、增效剂副作用、无人机、舰载机、形态），
另一边照着这些条件计算即可。
"""
import json
import os
import random
import re
import sys
import tempfile
import traceback
import types

pyfa_dir, in_path, out_path = sys.argv[1:4]
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'stubs'))
sys.path.insert(1, pyfa_dir)
sys._called_from_test = True  # 存档放内存里，不碰 ~/.pyfa

import config  # noqa: E402
config.defPaths(tempfile.mkdtemp(prefix='pyfa-save-'))

import eos.db  # noqa: E402,F401
import wx  # noqa: E402  （替身）

# 服务层会 import 几个界面模块：换成替身；fitCommands 只注册成包，不执行它的 __init__（会拉进所有对话框）
for name in ('gui.mainFrame', 'gui.globalEvents', 'gui.ssoLogin', 'gui.esiFittings'):
    sys.modules[name] = wx._SubModule(name)
for name in ('gui.fitCommands', 'gui.fitCommands.calc', 'gui.fitCommands.calc.module'):
    package = types.ModuleType(name)
    package.__path__ = [os.path.join(pyfa_dir, *name.split('.'))]
    sys.modules[name] = package

from eos.const import FittingHardpoint, FittingModuleState, FittingSlot  # noqa: E402
from eos.saveddata.booster import Booster  # noqa: E402
from eos.saveddata.character import Character  # noqa: E402
from eos.saveddata.commandLink import CommandLink  # noqa: E402
from eos.saveddata.module import Module  # noqa: E402
from eos.saveddata.damagePattern import DamagePattern  # noqa: E402
from eos.saveddata.fit import Fit  # noqa: E402
from eos.saveddata.implant import Implant  # noqa: E402
from eos.utils.spoolSupport import SpoolOptions, SpoolType  # noqa: E402
from service.market import Market  # noqa: E402
from service.port.eft import importEft  # noqa: E402
import eos.db.saveddata.queries  # noqa: E402,F401
import eos.config  # noqa: E402
from eos.saveddata.targetProfile import TargetProfile  # noqa: E402
from graphs.data.fitDamageStats import getter as graph_getters  # noqa: E402
from graphs.data.fitDamageStats.cache import ProjectedDataCache, TimeCache  # noqa: E402
from graphs.wrapper import SourceWrapper, TargetWrapper  # noqa: E402
from service.const import GraphDpsDroneMode, TargetResistMode  # noqa: E402
from service.settings import GraphSettings  # noqa: E402

eos.db.saveddata_meta.create_all(eos.db.saveddata_engine)

FULL_SPOOL = SpoolOptions(SpoolType.SPOOL_SCALE, 1, True)
RACK = {
    FittingSlot.HIGH: 'high', FittingSlot.MED: 'medium', FittingSlot.LOW: 'low',
    FittingSlot.RIG: 'rig', FittingSlot.SUBSYSTEM: 'subsystem', FittingSlot.SERVICE: 'service',
}
STATE = {
    FittingModuleState.OFFLINE: 'offline', FittingModuleState.ONLINE: 'online',
    FittingModuleState.ACTIVE: 'active', FittingModuleState.OVERHEATED: 'overload',
}
market = Market.getInstance()
ALL5 = Character.getAll5()
SKILL_ITEMS = [skill.item for skill in ALL5.skills]


def ship_attr(fit, name):
    value = fit.ship.getModifiedItemAttr(name)
    return None if value is None else float(value)


def make_character(mode, rng):
    if mode == 'all5':
        return ALL5
    fixed = {'all4': 4, 'all3': 3}.get(mode)
    character = Character('case-%d' % rng.randrange(1 << 30), 5)
    for item in SKILL_ITEMS:
        level = fixed if fixed is not None else rng.choice([0, 1, 2, 3, 4, 4, 5, 5, 5])
        character.getSkill(item).setLevel(level, ignoreRestrict=True)
    return character


def make_resolved_character(levels):
    character = Character('resolved', 5)
    for item in SKILL_ITEMS:
        level = levels.get(str(item.ID), levels.get(item.ID, 5))
        character.getSkill(item).setLevel(int(level), ignoreRestrict=True)
    return character


def set_states(fit, cfg, rng):
    fit.calculateModifiedAttributes()
    for mod in fit.modules:
        if mod.isEmpty or mod.slot == FittingSlot.SUBSYSTEM:
            continue
        if cfg.get('states') == 'random' and mod.slot != FittingSlot.RIG:
            options = [state for state in (FittingModuleState.OFFLINE, FittingModuleState.ONLINE,
                                           FittingModuleState.ACTIVE, FittingModuleState.ACTIVE,
                                           FittingModuleState.OVERHEATED) if mod.isValidState(state)]
            target = rng.choice(options)
        else:
            if mod.state == FittingModuleState.OFFLINE:
                continue
            target = mod.getMaxState(proposedState=FittingModuleState.ACTIVE)
        mod.state = target
        allowed = mod.canHaveState(target)
        if allowed is not True:
            mod.state = allowed if allowed is not False else FittingModuleState.ONLINE
    fit.clear()
    fit.calculateModifiedAttributes()


def launch_drones(fit, cfg, rng):
    max_active = int(fit.extraAttributes.get('maxActiveDrones') or 0)
    bandwidth = float(fit.ship.getModifiedItemAttr('droneBandwidth') or 0)
    for drone in fit.drones:
        drone.amountActive = 0
    for drone in fit.drones:
        per = float(drone.getModifiedItemAttr('droneBandwidthUsed') or 0)
        room = max_active if per <= 0 else min(max_active, int((bandwidth + 1e-9) // per))
        launch = max(0, min(drone.amount, room))
        if cfg.get('drones') == 'random':
            launch = rng.randint(0, launch)
        drone.amountActive = launch
        max_active -= launch
        bandwidth -= launch * per
    fit.clear()
    fit.calculateModifiedAttributes()


def launch_fighters(fit):
    """按顺序放进发射管（总数和各类别都不超），能力用 PyFa 的默认。"""
    tubes = int(fit.ship.getModifiedItemAttr('fighterTubes') or 0)
    # 建筑用另一套发射管属性，只能放 Standup 舰载机
    prefix = 'Standup' if fit.isStructure else ''
    per_class = {name: int(fit.ship.getModifiedItemAttr('fighter%sSlots' % name) or 0)
                 for name in (prefix + 'Light', prefix + 'Support', prefix + 'Heavy')}
    for fighter in fit.fighters:
        group = next((name for name in per_class if fighter.getModifiedItemAttr('fighterSquadronIs' + name)), None)
        if tubes > 0 and group and per_class[group] > 0 and fighter.amount > 0:
            fighter.active = True
            tubes -= 1
            per_class[group] -= 1
        else:
            fighter.active = False
    fit.clear()
    fit.calculateModifiedAttributes()


def mutate(eft, seed):
    """把击杀记录里的深渊装备（只有类型、没有属性）换成随机突变的结果，写成 PyFa 和引擎都认的 EFT 突变格式：
    装备行写成「基础装备 [n]」，末尾一段「[n] 基础装备 / 突变质体 / 属性 值, ...」。
    突变质体和基础装备在能产出这个深渊类型的组合里随机选，每项属性在突变范围内均匀随机。"""
    import sqlite3
    rng = random.Random(seed)
    db = sqlite3.connect(os.path.join(pyfa_dir, 'eve.db'))

    def one(sql, *params):
        row = db.execute(sql, params).fetchone()
        return row[0] if row else None

    out, sections = [], []
    for line in eft.split('\n'):
        # 只换装备行；无人机和货柜（「名称 xN」）里的深渊物品保持原样，引擎不读那里的突变
        match = re.match(r'^(?P<name>[^,\[]+?)(?P<rest>(,[^\[]*?)?)$', line)
        if match and re.search(r' x\d+$', line):
            match = None
        type_id = match and one('select typeID from invtypes where typeName=?', match.group('name'))
        plasmids = [row[0] for row in db.execute(
            'select typeID from mutaplasmids where resultingTypeID=? order by typeID', (type_id,))] if type_id else []
        bases = []
        if plasmids:
            plasmid = rng.choice(plasmids)
            # 名称在 PyFa 里要解析回同一个类型（PyFa 把一些旧名字映射到别的物品，例如 Gas Cloud Harvester I）
            bases = [row[0] for row in db.execute(
                'select m.applicableTypeID, t.typeName from mutaplasmidItems m join invtypes t on t.typeID = m.applicableTypeID '
                'where m.typeID=? and t.published=1 order by m.applicableTypeID', (plasmid,))
                if getattr(market.getItem(row[1]), 'ID', None) == row[0]]
        if not bases:
            out.append(line)
            continue
        base = rng.choice(bases)
        rolls = []
        for attribute, low, high in db.execute(
                'select attributeID, min, max from mutaplasmidAttributes where typeID=? order by attributeID',
                (plasmid,)).fetchall():
            value = one('select value from dgmtypeattribs where typeID=? and attributeID=?', base, attribute)
            if value is None:
                continue
            name = one('select attributeName from dgmattribs where attributeID=?', attribute)
            rolls.append('%s %s' % (name, repr(float('%.10g' % (value * rng.uniform(low, high))))))
        base_name = one('select typeName from invtypes where typeID=?', base)
        reference = len(sections) + 1
        out.append('%s%s [%d]' % (base_name, match.group('rest'), reference))
        sections.append('[%d] %s\n  %s\n  %s' % (
            reference, base_name, one('select typeName from invtypes where typeID=?', plasmid), ', '.join(rolls)))
    while out and out[-1] == '':
        out.pop()
    return '\n'.join(out + (['', '\n\n'.join(sections)] if sections else []))


# 提供加成的装配在 PyFa 里要先存进数据库才能关联；这里直接替换读取关联的两处，不写数据库
class BoosterInfo:
    active = True

    def __init__(self, booster):
        self.booster_fit = booster


Fit.commandFits = property(lambda self: getattr(self, 'test_boosters', []))
Fit.getCommandInfo = lambda self, _fit_id: BoosterInfo(self)


def add_scenario(fit, cfg):
    """环境效果和指挥加成：和 PyFa 界面里添加的效果相同"""
    for type_id in cfg.get('environment', []):
        beacon = Module(market.getItem(type_id))
        beacon.state = FittingModuleState.ACTIVE
        beacon.owner = fit
        fit.projectedModules.append(beacon)
        if beacon not in fit.projectedModules:
            raise RuntimeError('environment %d rejected' % type_id)
    for link in cfg.get('links', []):
        fit.commandLinks.append(CommandLink(link['type'], link['strength'], link['mindlink']))
    fit.test_boosters = []
    for booster_eft in cfg.get('boosters_fits', []):
        booster = importEft(booster_eft.splitlines())
        booster.character = ALL5
        for item in list(booster.modules) + list(booster.drones) + list(booster.fighters):
            if getattr(item, 'owner', None) is None:
                item.owner = booster
        set_states(booster, {}, random.Random(1))
        fit.test_boosters.append(booster)


# 伤害图的攻击方和目标要用算好的装配，按用例 id 留着
FITS = {}
# 炸弹不算：两边的面板都不计它的伤害
FIGHTER_ATTACKS = ('fighterAbilityAttackMissile', 'fighterAbilityMissiles')

GETTERS = {
    ('distance', 'dps'): graph_getters.Distance2DpsGetter,
    ('distance', 'volley'): graph_getters.Distance2VolleyGetter,
    ('targetSpeed', 'dps'): graph_getters.TgtSpeed2DpsGetter,
    ('targetSpeed', 'volley'): graph_getters.TgtSpeed2VolleyGetter,
    ('targetSignature', 'dps'): graph_getters.TgtSigRadius2DpsGetter,
    ('targetSignature', 'volley'): graph_getters.TgtSigRadius2VolleyGetter,
    ('time', 'dps'): graph_getters.Time2DpsGetter,
    ('time', 'volley'): graph_getters.Time2VolleyGetter,
    ('time', 'damage'): graph_getters.Time2InflictedDamageGetter,
}


def graph_values(graph):
    """伤害图：{attacker, target: 用例 id 或 {resists, speed, signature, radius, hp}, resistMode, params, options,
    points: [[横轴, 指标, x]]}，返回每个点的值"""
    source = SourceWrapper(FITS[graph['attacker']], 1)
    target = graph['target']
    if isinstance(target, str):
        item = FITS[target]
    else:
        em, thermal, kinetic, explosive = target['resists']
        item = TargetProfile(emAmount=em, thermalAmount=thermal, kineticAmount=kinetic, explosiveAmount=explosive,
                             maxVelocity=target['speed'], signatureRadius=target['signature'],
                             radius=target['radius'], hp=target['hp'])
    target = TargetWrapper(item, 1, 1)
    target.resistMode = getattr(TargetResistMode, {'weighted': 'weightedAverage'}.get(graph['resistMode'], graph['resistMode']))
    options = graph['options']
    settings = GraphSettings.getInstance()
    settings.set('mobileDroneMode', {
        'auto': GraphDpsDroneMode.auto, 'follow': GraphDpsDroneMode.followTarget,
        'stay': GraphDpsDroneMode.followAttacker}[options['drones']])
    settings.set('ignoreDCR', not options['droneRange'])
    settings.set('ignoreResists', not options['resists'])
    settings.set('ignoreLockRange', not options['lockRange'])
    settings.set('applyProjected', options['projected'])
    params = graph['params']
    misc = {
        'time': None,
        'distance': params.get('distance'),
        'atkSpeed': params['attackerSpeed'] * source.getMaxVelocity(),
        'atkAngle': params['attackerAngle'],
        'tgtSpeed': params['targetSpeed'] * target.getMaxVelocity(),
        'tgtAngle': params['targetAngle'],
    }
    holder = types.SimpleNamespace(_timeCache=TimeCache(), _projectedCache=ProjectedDataCache())
    # 充能按满级算
    eos.config.settings['globalDefaultSpoolupPercentage'] = 1.0
    return [float(GETTERS[axis, metric](holder).getPoint(x=x, miscParams=misc, src=source, tgt=target))
            for axis, metric, x in graph['points']]


RACK_CODE = {'high': 'h', 'medium': 'm', 'low': 'l', 'rig': 'r', 'subsystem': 's', 'service': 'v'}
STATE_BY_CODE = {'offline': FittingModuleState.OFFLINE, 'online': FittingModuleState.ONLINE,
                 'active': FittingModuleState.ACTIVE, 'overload': FittingModuleState.OVERHEATED}


def apply_resolved(fit, cfg, resolved, rng):
    """按夹具里已经确定的技能、状态、无人机等条件重算，不给随机条件重新抽样"""
    fit.character = make_resolved_character(resolved['skills'])
    for entry in resolved.get('implants', []):
        type_id = entry[0] if isinstance(entry, list) else entry
        item = market.getItem(type_id)
        if item is not None:
            try:
                fit.implants.append(Implant(item))
            except ValueError:
                pass
    for spec in resolved.get('boosters', []):
        type_id = spec[0] if isinstance(spec, list) else spec['type_id']
        active = spec[2] if isinstance(spec, list) and len(spec) > 2 else spec.get('active', [])
        item = market.getItem(type_id)
        if item is None:
            continue
        try:
            booster = Booster(item)
        except ValueError:
            continue
        fit.boosters.append(booster)
        for side_effect in booster.sideEffects:
            side_effect.active = side_effect.effectID in active
    mode_id = resolved.get('mode')
    if mode_id is not None and fit.ship.modes:
        fit.mode = next((mode for mode in fit.ship.modes if mode.item.ID == mode_id), None)

    add_scenario(fit, cfg)
    target_states = {}
    for code in resolved.get('states', '').split():
        if len(code) >= 3:
            target_states[(code[0], int(code[1:-1]))] = code[-1]
    positions = {}
    for mod in fit.modules:
        if mod.slot not in RACK:
            continue
        index = positions.get(mod.slot, 0)
        positions[mod.slot] = index + 1
        if mod.isEmpty:
            continue
        key = (RACK_CODE[RACK[mod.slot]], index)
        state_name = target_states.get(key)
        if state_name is None:
            continue
        target = STATE_BY_CODE[state_name]
        mod.state = target
        allowed = mod.canHaveState(target)
        if allowed is not True:
            mod.state = allowed if allowed is not False else FittingModuleState.ONLINE
    drone_counts = {str(key): int(value) for key, value in resolved.get('drones', {}).items()}
    for drone in fit.drones:
        drone.amountActive = drone_counts.get(str(drone.itemID), 0)
    fighter_ids = {str(entry[0]) for entry in resolved.get('fighters', [])}
    for fighter in fit.fighters:
        fighter.active = str(fighter.itemID) in fighter_ids
    fit.clear()
    fit.calculateModifiedAttributes()


def compute(eft, cfg, case_id=None):
    rng = random.Random(cfg.get('seed', 0))
    resolved = cfg.get('resolved')
    if resolved is None and cfg.get('mutate') is not None:
        eft = mutate(eft, cfg['mutate'])
    fit = importEft(eft.splitlines())
    if fit is None:
        raise RuntimeError('import failed')
    if resolved is None:
        fit.character = make_character(cfg.get('skills', 'all5'), rng)
    fit.pilotSecurity = cfg.get('security', 0)
    for item in list(fit.modules) + list(fit.drones) + list(fit.fighters):
        if getattr(item, 'owner', None) is None:
            item.owner = fit
    damage = cfg.get('damage', [1, 1, 1, 1])
    fit.damagePattern = DamagePattern(*damage)
    fit.factorReload = False

    if resolved is not None:
        apply_resolved(fit, cfg, resolved, rng)
    else:
        for type_id in cfg.get('implants', []):
            item = market.getItem(type_id)
            if item is not None:
                try:
                    fit.implants.append(Implant(item))
                except ValueError:
                    pass
        for spec in cfg.get('boosters', []):
            item = market.getItem(spec['name'])
            if item is None:
                continue
            try:
                booster = Booster(item)
            except ValueError:
                continue
            fit.boosters.append(booster)
            for side_effect in booster.sideEffects:
                side_effect.active = spec['side'] == 'all' or (spec['side'] == 'random' and rng.random() < 0.5)
        if cfg.get('mode') is not None and fit.ship.modes:
            modes = list(fit.ship.modes)
            fit.mode = modes[cfg['mode'] % len(modes)]

        add_scenario(fit, cfg)
        set_states(fit, cfg, rng)
        launch_drones(fit, cfg, rng)
        launch_fighters(fit)

    FITS[case_id] = fit
    states = []
    positions = {}
    for mod in fit.modules:
        if mod.slot not in RACK:
            continue
        index = positions.get(mod.slot, 0)
        positions[mod.slot] = index + 1
        if not mod.isEmpty:
            states.append([RACK[mod.slot], index, mod.itemID, STATE[mod.state]])

    tank = fit.tank
    effective = fit.effectiveTank
    weapon_dps = fit.getWeaponDps(spoolOptions=FULL_SPOOL).total
    weapon_volley = fit.getWeaponVolley(spoolOptions=FULL_SPOOL).total
    drone_dps = fit.getDroneDps().total
    fit.factorReload = True
    fit.clearFactorReloadDependentData()
    weapon_dps_reload = fit.getWeaponDps(spoolOptions=FULL_SPOOL).total
    fit.factorReload = False
    fit.clearFactorReloadDependentData()

    stats = {
        'hp.shield': fit.hp['shield'], 'hp.armor': fit.hp['armor'], 'hp.hull': fit.hp['hull'],
        'ehp.shield': fit.ehp['shield'], 'ehp.armor': fit.ehp['armor'], 'ehp.hull': fit.ehp['hull'],
        'maxSpeed': fit.maxSpeed, 'signatureRadius': ship_attr(fit, 'signatureRadius'),
        'maxTargetRange': fit.maxTargetRange, 'scanResolution': ship_attr(fit, 'scanResolution'),
        'scanStrength': fit.scanStrength, 'maxTargets': fit.maxTargets,
        'mass': ship_attr(fit, 'mass'), 'agility': ship_attr(fit, 'agility'), 'alignTime': fit.alignTime,
        # 建筑不会跃迁，PyFa 给的是默认值
        'warpSpeed': None if fit.isStructure else fit.warpSpeed,
        'capacitorCapacity': ship_attr(fit, 'capacitorCapacity'), 'rechargeRate': ship_attr(fit, 'rechargeRate'),
        'capStable': bool(fit.capStable), 'capState': fit.capState,
        'cpuOutput': ship_attr(fit, 'cpuOutput'), 'powerOutput': ship_attr(fit, 'powerOutput'),
        'cpuUsed': fit.cpuUsed, 'powerUsed': fit.pgUsed, 'calibrationUsed': fit.calibrationUsed,
        'droneBandwidth': ship_attr(fit, 'droneBandwidth'), 'droneBay': ship_attr(fit, 'droneCapacity'),
        'weaponDps': weapon_dps, 'weaponDpsReload': weapon_dps_reload, 'weaponVolley': weapon_volley,
        'droneDps': drone_dps,
        'rep.shield': tank['shieldRepair'], 'rep.armor': tank['armorRepair'], 'rep.hull': tank['hullRepair'],
        'erep.shield': effective['shieldRepair'], 'erep.armor': effective['armorRepair'],
        'erep.hull': effective['hullRepair'], 'passiveShield': tank['passiveShield'],
    }
    for layer, prefix in (('shield', 'shield'), ('armor', 'armor'), ('hull', '')):
        for kind in ('Em', 'Thermal', 'Kinetic', 'Explosive'):
            name = (prefix + kind if prefix else kind[0].lower() + kind[1:]) + 'DamageResonance'
            stats['res.%s.%s' % (layer, kind.lower())] = ship_attr(fit, name)

    return {
        'eft': eft,
        'ship': fit.shipID,
        'mode': fit.mode.item.ID if fit.mode else None,
        'states': states,
        'drones': {str(drone.itemID): drone.amountActive for drone in fit.drones if drone.amountActive},
        'fighters': [[fighter.itemID, fighter.amount] for fighter in fit.fighters if fighter.active],
        'implants': [[implant.itemID, int(implant.slot)] for implant in fit.implants],
        'boosters': [[booster.itemID, int(booster.slot),
                      [side_effect.effectID for side_effect in booster.sideEffects if side_effect.active]]
                     for booster in fit.boosters],
        # 装在炮台硬点上的模块：电容模拟里同类炮台同时激活
        'turrets': sorted({mod.itemID for mod in fit.modules
                           if not mod.isEmpty and mod.hardpoint == FittingHardpoint.TURRET}),
        # 收割者类末日（doomsdaySlash）：伤害持续期间每个目标只受一次伤害
        'single_hit': sorted({mod.itemID for mod in fit.modules
                              if not mod.isEmpty and 'doomsdaySlash' in mod.item.effects}),
        'skills': {str(skill.item.ID): int(skill.level) for skill in fit.character.skills},
        'stats': {key: (None if value is None else (value if isinstance(value, bool) else float(value)))
                  for key, value in stats.items()},
    }


source = json.load(open(in_path, encoding='utf-8'))
cases = source['cases'] if isinstance(source, dict) else source
results = []
for case in cases:
    try:
        results.append({'id': case['id'], **compute(case['eft'], case.get('cfg', {}), case['id'])})
    except Exception as error:  # 单个用例出错不影响其他用例
        results.append({'id': case['id'], 'error': repr(error), 'trace': traceback.format_exc()[-800:]})
# 面板的 DPS 计入舰载机的全部攻击，伤害图却只算启用的能力，默认只启用主攻击：全部启用后再取点
for fit in FITS.values():
    for fighter in fit.fighters:
        for ability in fighter.abilities:
            ability.active = ability.active or (
                fighter.active and ability.attrPrefix in FIGHTER_ATTACKS)
    fit.clear()
    fit.calculateModifiedAttributes()

graphs = []
for graph in source.get('graphs', []) if isinstance(source, dict) else []:
    try:
        # 伤害图里计入换弹（和界面时间轴一致）
        FITS[graph['attacker']].factorReload = True
        FITS[graph['attacker']].clearFactorReloadDependentData()
        graphs.append({'values': graph_values({**graph, 'points': [p for p in graph['points'] if p[0] == 'time']})})
        FITS[graph['attacker']].factorReload = False
        FITS[graph['attacker']].clearFactorReloadDependentData()
        graphs[-1]['values'] = (graph_values({**graph, 'points': [p for p in graph['points'] if p[0] != 'time']})
                                + graphs[-1]['values'])
    except Exception as error:
        graphs.append({'error': repr(error), 'trace': traceback.format_exc()[-800:]})
output = {'cases': results, 'graphs': graphs} if isinstance(source, dict) else results
json.dump(output, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False)
print('%d cases, %d errors' % (len(results), sum(1 for result in results if 'error' in result)))
if graphs:
    print('%d graphs, %d errors' % (len(graphs), sum(1 for graph in graphs if 'error' in graph)))
