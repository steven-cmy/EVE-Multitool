# 让 PyFa 的非界面代码能 import 的 wxPython 替身：任何属性都返回一个什么也不做的对象。
import sys, types

class _Meta(type):
    def __getattr__(cls, name):
        if name.startswith('__'):
            raise AttributeError(name)
        return _Dummy
    def __or__(cls, o): return cls
    __ror__ = __or__

class _Dummy(metaclass=_Meta):
    def __init__(self, *a, **k): pass
    def __call__(self, *a, **k): return _Dummy()
    def __getattr__(self, name):
        if name.startswith('__'):
            raise AttributeError(name)
        return _Dummy()
    def __iter__(self): return iter(())
    def __bool__(self): return False
    def __int__(self): return 0
    def __or__(self, o): return self
    __ror__ = __or__
    def __add__(self, o): return self
    __radd__ = __add__

class _SubModule(types.ModuleType):
    def __getattr__(self, name):
        if name.startswith('__'):
            raise AttributeError(name)
        return _Dummy

def __getattr__(name):
    if name.startswith('__'):
        raise AttributeError(name)
    return _Dummy

def _event():
    return _Dummy, _Dummy()

_this = sys.modules[__name__]
SUBS = ['lib', 'lib.newevent', 'lib.agw', 'lib.agw.hyperlink', 'lib.agw.aui', 'lib.agw.floatspin',
        'lib.agw.supertooltip', 'lib.mixins', 'lib.mixins.listctrl', 'lib.intctrl', 'lib.scrolledpanel',
        'lib.buttons', 'lib.inspection', 'lib.colourselect', 'lib.embeddedimage', 'lib.wordwrap',
        'lib.expando', 'lib.gizmos', 'adv', 'html', 'grid', 'dataview', 'richtext', 'aui', 'propgrid',
        'stc', 'svg', 'xrc', 'lib.agw.persist']
for sub in SUBS:
    full = 'wx.' + sub
    mod = _SubModule(full)
    sys.modules[full] = mod
    parent_name, _, leaf = full.rpartition('.')
    setattr(sys.modules[parent_name], leaf, mod)
sys.modules['wx.lib.newevent'].NewEvent = _event
sys.modules['wx.lib.newevent'].NewCommandEvent = _event
