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
输出里带上 PyFa 实际采用的所有条件（模块状态、技能、植入体、增效剂副作用、无人机、舰载机、形态），
另一边照着这些条件计算即可。
"""
import json
import os
import random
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

from eos.const import FittingModuleState, FittingSlot  # noqa: E402
from eos.saveddata.booster import Booster  # noqa: E402
from eos.saveddata.character import Character  # noqa: E402
from eos.saveddata.damagePattern import DamagePattern  # noqa: E402
from eos.saveddata.implant import Implant  # noqa: E402
from eos.utils.spoolSupport import SpoolOptions, SpoolType  # noqa: E402
from service.market import Market  # noqa: E402
from service.port.eft import importEft  # noqa: E402
import eos.db.saveddata.queries  # noqa: E402,F401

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
    per_class = {name: int(fit.ship.getModifiedItemAttr('fighter%sSlots' % name) or 0)
                 for name in ('Light', 'Support', 'Heavy')}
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


def compute(eft, cfg):
    rng = random.Random(cfg.get('seed', 0))
    fit = importEft(eft.splitlines())
    if fit is None:
        raise RuntimeError('import failed')
    fit.character = make_character(cfg.get('skills', 'all5'), rng)
    fit.pilotSecurity = cfg.get('security', 0)
    for item in list(fit.modules) + list(fit.drones) + list(fit.fighters):
        if getattr(item, 'owner', None) is None:
            item.owner = fit
    damage = cfg.get('damage', [1, 1, 1, 1])
    fit.damagePattern = DamagePattern(*damage)
    fit.factorReload = False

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

    set_states(fit, cfg, rng)
    launch_drones(fit, cfg, rng)
    launch_fighters(fit)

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
        'warpSpeed': fit.warpSpeed,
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
        'ship': fit.shipID,
        'mode': fit.mode.item.ID if fit.mode else None,
        'states': states,
        'drones': {str(drone.itemID): drone.amountActive for drone in fit.drones if drone.amountActive},
        'fighters': [[fighter.itemID, fighter.amount] for fighter in fit.fighters if fighter.active],
        'implants': [[implant.itemID, int(implant.slot)] for implant in fit.implants],
        'boosters': [[booster.itemID, int(booster.slot),
                      [side_effect.effectID for side_effect in booster.sideEffects if side_effect.active]]
                     for booster in fit.boosters],
        'skills': {str(skill.item.ID): int(skill.level) for skill in fit.character.skills},
        'stats': {key: (None if value is None else (value if isinstance(value, bool) else float(value)))
                  for key, value in stats.items()},
    }


cases = json.load(open(in_path, encoding='utf-8'))
results = []
for case in cases:
    try:
        results.append({'id': case['id'], **compute(case['eft'], case.get('cfg', {}))})
    except Exception as error:  # 单个用例出错不影响其他用例
        results.append({'id': case['id'], 'error': repr(error), 'trace': traceback.format_exc()[-800:]})
json.dump(results, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False)
print('%d cases, %d errors' % (len(results), sum(1 for result in results if 'error' in result)))
