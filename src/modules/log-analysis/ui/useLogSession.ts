import { computed, ref, shallowRef } from 'vue';
import { toBins } from '../domain/bins';
import { DRY_DEFAULTS, detectDry, energyTotals } from '../domain/energy';
import { detailByTarget } from '../domain/targetDetail';
import { computeMetrics, buildTimeline, metricsByPlayer } from '../domain/analysis';
import { controlIntervals } from '../domain/control';
import { damageByTarget, focusRate, focusRateWindowed } from '../domain/targets';
import { mergeLogs, timeline as mergedTimeline } from '../domain/merge';
import { dedupedEvents, pairEvents } from '../domain/pairing';
import { parseLogStream } from '../domain/parser';
import { buildPlayers } from '../domain/players';
import type { ParsedLog } from '../domain/types';

const GROUPS_KEY = 'log-analysis.groups';

/** 只存“哪些角色属于同一个玩家”这类设置，不含任何日志内容。 */
function loadGroups(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/**
 * 日志分析会话：读入的日志只在内存里，不上传、不写存储（只有玩家分组设置会存本地）。
 * 解析是流式分块的，每读一块都会让出主线程；以后需要时可整体搬进 Worker。
 */
export function useLogSession() {
  const parsed = shallowRef<ParsedLog[]>([]);
  const progress = ref<{ name: string; done: number; total: number } | null>(null);
  const failed = ref<string[]>([]);
  const gapSec = ref(15);
  const groups = ref<Record<string, string>>(loadGroups());

  async function addFiles(files: File[]): Promise<void> {
    const txt = files.filter((f) => /\.txt$/i.test(f.name));
    const out = [...parsed.value];
    for (let i = 0; i < txt.length; i++) {
      progress.value = { name: txt[i].name, done: i, total: txt.length };
      try {
        out.push(await parseLogStream(txt[i].stream(), txt[i].name));
      } catch {
        failed.value = [...failed.value, txt[i].name];
      }
      parsed.value = [...out];
    }
    progress.value = null;
  }

  function clear(): void {
    parsed.value = [];
    failed.value = [];
  }

  /** 把角色归入某个玩家；`playerId` 为空或等于自己则恢复独立玩家。 */
  function assign(charKey: string, playerId: string | undefined): void {
    const next = { ...groups.value };
    if (!playerId || playerId === charKey) delete next[charKey];
    else next[charKey] = playerId;
    groups.value = next;
    try {
      localStorage.setItem(GROUPS_KEY, JSON.stringify(next));
    } catch {
      /* 存储不可用时只在本次会话生效 */
    }
  }

  const merged = computed(() => mergeLogs(parsed.value));
  const pairing = computed(() => pairEvents(merged.value.characters));
  /** 全队口径：双方视角只算一次。 */
  const events = computed(() => dedupedEvents(pairing.value, merged.value.characters));
  /** 每个角色自己日志里的全部事件：玩家行按自己的视角统计（给出和收到都算）。 */
  const ownEvents = computed(() => mergedTimeline(merged.value).map((e) => ({ char: e.char, event: e })));
  const players = computed(() => buildPlayers(merged.value.characters, groups.value));
  const byPlayer = computed(() => metricsByPlayer(ownEvents.value, players.value, { gapSec: gapSec.value }));
  const team = computed(() => computeMetrics(events.value, { gapSec: gapSec.value }));
  const timeline = computed(() => buildTimeline(ownEvents.value, players.value));
  const targets = computed(() => damageByTarget(ownEvents.value, players.value));
  const focus = computed(() => focusRate(targets.value));
  const FOCUS_WINDOW_SEC = 10;
  const focusWindowed = computed(() => focusRateWindowed(ownEvents.value, FOCUS_WINDOW_SEC));
  /** 控制/压制区间合并的最大间隔（秒）。 */
  const CONTROL_GAP_SEC = 5;
  const control = computed(() => controlIntervals(ownEvents.value, CONTROL_GAP_SEC * 1000));
  const bins = computed(() => toBins(ownEvents.value));
  /** 毁空判定的阈值：低于“满额周期量”的这个百分比算接近 0。 */
  const dryPercent = ref(DRY_DEFAULTS.ratio * 100);
  const dry = computed(() => detectDry(bins.value, { ...DRY_DEFAULTS, ratio: dryPercent.value / 100 }));
  const targetDetails = computed(() => detailByTarget(ownEvents.value, players.value, CONTROL_GAP_SEC * 1000));
  const energyByPlayer = computed(() => players.value.map((p) => ({ player: p, totals: energyTotals(bins.value.filter((b) => p.characters.includes(b.char))) })));
  const unknownLines = computed(() => [...merged.value.unknown].sort((a, b) => b[1] - a[1]));
  const unknownTotal = computed(() => unknownLines.value.reduce((a, [, n]) => a + n, 0));

  return { bins, dry, dryPercent, targetDetails, energyByPlayer, FOCUS_WINDOW_SEC, CONTROL_GAP_SEC, targets, focus, focusWindowed, control, parsed, progress, failed, gapSec, groups, addFiles, clear, assign, merged, pairing, events, players, byPlayer, team, timeline, unknownLines, unknownTotal };
}
