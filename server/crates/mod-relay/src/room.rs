//! 房间状态：每个成员一份滚动指标（与前端 `RollingMetrics` 同口径），服务器合并后广播汇总。

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

use crate::protocol::{CtlRow, MemberRow, SecondBin, Snapshot, TargetRow};

pub const WINDOW_SECS: i64 = 60;
pub const CTL_GAP_SECS: i64 = 5;
pub const MAX_TARGETS_PER_MEMBER: usize = 200;
pub const MAX_BIN_TARGETS: usize = 64;
/// 接受的桶时间范围：不早于现在一小时，不晚于现在两分钟。
const MAX_PAST_SECS: i64 = 3600;
const MAX_FUTURE_SECS: i64 = 120;
const MAX_STR: usize = 64;
const MAX_VALUE: f64 = 1.0e9;

#[derive(Debug, Clone)]
struct Mini {
    t: i64,
    dmg_out: f64,
    rep_out: f64,
    dmg_in: f64,
}

#[derive(Debug, Clone)]
struct Interval {
    dir: String,
    kind: String,
    other: String,
    start: i64,
    end: i64,
    count: u32,
}

#[derive(Debug, Default)]
pub struct Member {
    pub name: String,
    ring: VecDeque<Mini>,
    pub last_t: i64,
    pub last_seq: u64,
    dmg_out: f64,
    rep_out: f64,
    by_target: HashMap<String, f64>,
    open: HashMap<String, Interval>,
    closed: VecDeque<Interval>,
    pub last_seen: i64,
}

fn clean(s: &str) -> String {
    s.chars().take(MAX_STR).collect()
}

fn sum(map: &HashMap<String, f64>) -> f64 {
    map.values()
        .filter(|v| v.is_finite())
        .sum::<f64>()
        .clamp(0.0, MAX_VALUE)
}

impl Member {
    fn rate(&self, now: i64, w: i64, f: impl Fn(&Mini) -> f64) -> f64 {
        self.ring
            .iter()
            .filter(|b| b.t > now - w)
            .map(f)
            .sum::<f64>()
            / w as f64
    }

    fn push(&mut self, bin: &SecondBin, now: i64) {
        let dmg_out = sum(&bin.dmg_out);
        let rep_out = sum(&bin.rep_out);
        self.ring.push_back(Mini {
            t: bin.t,
            dmg_out,
            rep_out,
            dmg_in: bin.dmg_in.clamp(0.0, MAX_VALUE),
        });
        self.dmg_out += dmg_out;
        self.rep_out += rep_out;
        self.last_t = bin.t;
        self.last_seq = self.last_seq.max(bin.seq);
        self.last_seen = now;
        for (k, v) in bin.dmg_out.iter().take(MAX_BIN_TARGETS) {
            if !v.is_finite() || *v <= 0.0 {
                continue;
            }
            let key = if self.by_target.contains_key(k)
                || self.by_target.len() < MAX_TARGETS_PER_MEMBER
            {
                clean(k)
            } else {
                "…".to_owned()
            };
            *self.by_target.entry(key).or_insert(0.0) += v.min(MAX_VALUE);
        }
        for c in bin.ctl.iter().take(16) {
            if !matches!(c.dir.as_str(), "in" | "out") || c.kind.len() > 16 {
                continue;
            }
            let other = clean(&c.other);
            let key = format!("{}|{}|{}", c.dir, c.kind, other);
            match self.open.get_mut(&key) {
                Some(i) if bin.t - i.end <= CTL_GAP_SECS => {
                    i.end = bin.t;
                    i.count += c.n.min(1000);
                }
                _ => {
                    if let Some(old) = self.open.remove(&key) {
                        self.close(old);
                    }
                    self.open.insert(
                        key,
                        Interval {
                            dir: c.dir.clone(),
                            kind: c.kind.clone(),
                            other,
                            start: bin.t,
                            end: bin.t,
                            count: c.n.min(1000),
                        },
                    );
                }
            }
        }
    }

    fn close(&mut self, i: Interval) {
        self.closed.push_back(i);
        while self.closed.len() > 50 {
            self.closed.pop_front();
        }
    }

    fn trim(&mut self, now: i64) {
        while self.ring.front().is_some_and(|b| b.t <= now - WINDOW_SECS) {
            self.ring.pop_front();
        }
        let stale: Vec<String> = self
            .open
            .iter()
            .filter(|(_, i)| now - i.end > CTL_GAP_SECS)
            .map(|(k, _)| k.clone())
            .collect();
        for k in stale {
            if let Some(i) = self.open.remove(&k) {
                self.close(i);
            }
        }
    }
}

#[derive(Debug)]
pub struct Room {
    pub created: i64,
    pub last_activity: i64,
    members: HashMap<String, Member>,
    /// 被房主踢出的角色：不再接收其数据。
    banned: HashMap<String, ()>,
    pub max_members: usize,
    cache: Option<(i64, Arc<Vec<MemberRow>>, Arc<Snapshot>)>,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Reject {
    Banned,
    Full,
    Time,
    Duplicate,
}

impl Room {
    pub fn new(now: i64, max_members: usize) -> Self {
        Self {
            created: now,
            last_activity: now,
            members: HashMap::new(),
            banned: HashMap::new(),
            max_members,
            cache: None,
        }
    }

    pub fn member_count(&self) -> usize {
        self.members.len()
    }

    /// 登记角色（hello 时调用）；返回是否被接受。
    pub fn join(&mut self, char: &str, name: &str, now: i64) -> Result<(), Reject> {
        if char.is_empty() || char.len() > 40 {
            return Err(Reject::Time);
        }
        if self.banned.contains_key(char) {
            return Err(Reject::Banned);
        }
        if !self.members.contains_key(char) && self.members.len() >= self.max_members {
            return Err(Reject::Full);
        }
        let m = self
            .members
            .entry(char.to_owned())
            .or_insert_with(|| Member {
                last_t: i64::MIN,
                ..Member::default()
            });
        m.name = clean(name);
        m.last_seen = now;
        self.last_activity = now;
        Ok(())
    }

    /// 收一个桶；成功返回该角色已入账的最大 seq（用于确认）。
    pub fn push(&mut self, bin: &SecondBin, now: i64) -> Result<u64, Reject> {
        if bin.t < now - MAX_PAST_SECS || bin.t > now + MAX_FUTURE_SECS {
            return Err(Reject::Time);
        }
        if self.banned.contains_key(&bin.char) {
            return Err(Reject::Banned);
        }
        let Some(m) = self.members.get_mut(&bin.char) else {
            return Err(Reject::Full);
        };
        if bin.t <= m.last_t {
            return Err(Reject::Duplicate);
        }
        m.push(bin, now);
        self.last_activity = now;
        Ok(m.last_seq)
    }

    pub fn kick(&mut self, char: &str) -> bool {
        self.banned.insert(char.to_owned(), ());
        self.cache = None;
        self.members.remove(char).is_some()
    }

    /// 汇总快照（同一秒内复用缓存）。
    pub fn snapshot(&mut self, now: i64) -> (Arc<Vec<MemberRow>>, Arc<Snapshot>) {
        if let Some((t, rows, snap)) = &self.cache {
            if *t == now {
                return (Arc::clone(rows), Arc::clone(snap));
            }
        }
        for m in self.members.values_mut() {
            m.trim(now);
        }
        let mut rows: Vec<MemberRow> = self
            .members
            .iter()
            .map(|(c, m)| MemberRow {
                char: c.clone(),
                name: if m.name.is_empty() {
                    c.clone()
                } else {
                    m.name.clone()
                },
                dps: [
                    m.rate(now, 10, |b| b.dmg_out).round() as i64,
                    m.rate(now, 30, |b| b.dmg_out).round() as i64,
                    m.rate(now, 60, |b| b.dmg_out).round() as i64,
                ],
                hps30: m.rate(now, 30, |b| b.rep_out).round() as i64,
                taken10: m.rate(now, 10, |b| b.dmg_in).round() as i64,
                dmg_out: m.dmg_out.round() as i64,
                rep_out: m.rep_out.round() as i64,
                idle: (now - m.last_seen).max(0),
            })
            .collect();
        rows.sort_by(|a, b| b.dps[1].cmp(&a.dps[1]).then_with(|| a.char.cmp(&b.char)));
        let mut targets: HashMap<&str, f64> = HashMap::new();
        for m in self.members.values() {
            for (k, v) in &m.by_target {
                *targets.entry(k).or_insert(0.0) += v;
            }
        }
        let total: f64 = targets.values().sum();
        let total = if total > 0.0 { total } else { 0.0 };
        let mut t: Vec<TargetRow> = targets
            .into_iter()
            .map(|(k, v)| TargetRow {
                key: k.to_owned(),
                damage: v.round() as i64,
            })
            .collect();
        t.sort_by(|a, b| b.damage.cmp(&a.damage).then_with(|| a.key.cmp(&b.key)));
        let focus = if total > 0.0 {
            t.first().map_or(0.0, |x| x.damage as f64 / total)
        } else {
            0.0
        };
        t.truncate(20);
        let mut ctl: Vec<CtlRow> = Vec::new();
        for (c, m) in &self.members {
            for i in m.open.values().chain(m.closed.iter().rev().take(5)) {
                ctl.push(CtlRow {
                    char: c.clone(),
                    dir: i.dir.clone(),
                    kind: i.kind.clone(),
                    other: i.other.clone(),
                    start: i.start,
                    end: i.end,
                    count: i.count,
                });
            }
        }
        ctl.sort_by(|a, b| b.end.cmp(&a.end).then_with(|| a.char.cmp(&b.char)));
        ctl.truncate(30);
        let snap = Snapshot {
            kind: "snap",
            t: now,
            full: true,
            count: rows.len(),
            team_dps: rows.iter().fold([0; 3], |mut a, r| {
                for (i, v) in r.dps.iter().enumerate() {
                    a[i] += v;
                }
                a
            }),
            team_hps30: rows.iter().map(|r| r.hps30).sum::<i64>(),
            focus,
            members: rows.clone(),
            removed: Vec::new(),
            targets: Some(t),
            ctl: Some(ctl),
        };
        let (rows, snap) = (Arc::new(rows), Arc::new(snap));
        self.cache = Some((now, Arc::clone(&rows), Arc::clone(&snap)));
        (rows, snap)
    }
}

/// 把完整快照裁成相对上一条的增量：只含变化的成员；目标表和控制表与上一条相同就省略；`team` 模式不含成员行。
pub fn delta(
    snap: &Snapshot,
    prev: Option<(&HashMap<String, MemberRow>, &Snapshot)>,
    team_only: bool,
) -> Snapshot {
    let mut out = snap.clone();
    if team_only {
        out.members.clear();
    }
    let Some((rows, prev_snap)) = prev else {
        return out;
    };
    if out.targets == prev_snap.targets {
        out.targets = None;
    }
    if out.ctl == prev_snap.ctl {
        out.ctl = None;
    }
    out.full = team_only;
    if !team_only {
        out.members
            .retain(|r| rows.get(&r.char).is_none_or(|old| old != r));
        let now_set: std::collections::HashSet<&String> =
            snap.members.iter().map(|r| &r.char).collect();
        out.removed = rows
            .keys()
            .filter(|k| !now_set.contains(k))
            .cloned()
            .collect();
    }
    out
}

impl Room {
    pub fn last_seq(&self, char: &str) -> u64 {
        self.members.get(char).map_or(0, |m| m.last_seq)
    }

    pub fn is_banned(&self, char: &str) -> bool {
        self.banned.contains_key(char)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::protocol::CtlEntry;

    fn bin(char: &str, t: i64, seq: u64, target: &str, dmg: f64) -> SecondBin {
        SecondBin {
            char: char.into(),
            t,
            seq,
            dmg_out: HashMap::from([(target.to_owned(), dmg)]),
            ..SecondBin::default()
        }
    }

    #[test]
    fn rates_totals_and_targets_match_the_client_side_numbers() {
        let mut r = Room::new(1000, 256);
        r.join("a", "Alpha", 1000).unwrap();
        for s in 0..40 {
            r.push(
                &bin(
                    "a",
                    1000 + s,
                    s as u64,
                    if s % 3 == 0 { "Y" } else { "X" },
                    100.0 + s as f64,
                ),
                1040,
            )
            .unwrap();
        }
        let (rows, snap) = r.snapshot(1040);
        let row = &rows[0];
        // 最近 10 秒（t 在 (1030, 1040]）：s = 31..=39
        let last10: f64 = (31..40).map(|s| 100.0 + s as f64).sum();
        assert_eq!(row.dps[0], (last10 / 10.0).round() as i64);
        assert_eq!(
            row.dmg_out,
            (0..40).map(|s| 100.0 + s as f64).sum::<f64>() as i64
        );
        assert_eq!(snap.targets.as_ref().unwrap()[0].key, "X");
        assert!(snap.focus > 0.5 && snap.focus < 1.0);
    }

    #[test]
    fn duplicate_and_out_of_range_bins_are_rejected_and_old_data_slides_out() {
        let mut r = Room::new(1000, 256);
        r.join("a", "A", 1000).unwrap();
        r.push(&bin("a", 1000, 0, "X", 10.0), 1000).unwrap();
        assert_eq!(
            r.push(&bin("a", 1000, 0, "X", 10.0), 1000),
            Err(Reject::Duplicate)
        );
        assert_eq!(
            r.push(&bin("a", 1000 + 10_000, 1, "X", 10.0), 1000),
            Err(Reject::Time)
        );
        assert_eq!(
            r.push(&bin("a", 1000 - 10_000, 1, "X", 10.0), 1000),
            Err(Reject::Time)
        );
        assert_eq!(r.snapshot(1005).0[0].dps[0], 1);
        assert_eq!(r.snapshot(1070).0[0].dps[2], 0);
        assert_eq!(r.snapshot(1070).0[0].dmg_out, 10);
    }

    #[test]
    fn limits_members_and_bans_kicked_characters() {
        let mut r = Room::new(0, 2);
        r.join("a", "", 0).unwrap();
        r.join("b", "", 0).unwrap();
        assert_eq!(r.join("c", "", 0), Err(Reject::Full));
        assert!(r.kick("a"));
        assert_eq!(r.join("a", "", 0), Err(Reject::Banned));
        assert_eq!(r.push(&bin("a", 0, 0, "X", 1.0), 0), Err(Reject::Banned));
        assert!(r.is_banned("a"));
    }

    #[test]
    fn control_intervals_merge_within_the_gap() {
        let mut r = Room::new(0, 8);
        r.join("a", "", 0).unwrap();
        for (i, t) in [0, 4, 8, 30].into_iter().enumerate() {
            let mut b = bin("a", t, i as u64, "X", 0.0);
            b.ctl = vec![CtlEntry {
                dir: "in".into(),
                kind: "scram".into(),
                other: "Rat".into(),
                n: 1,
                gj: 0.0,
            }];
            r.push(&b, 30).unwrap();
        }
        let (_, snap) = r.snapshot(31);
        let spans: Vec<(i64, i64, u32)> = snap
            .ctl
            .as_ref()
            .unwrap()
            .iter()
            .map(|c| (c.start, c.end, c.count))
            .collect();
        assert!(spans.contains(&(0, 8, 3)));
        assert!(spans.contains(&(30, 30, 1)));
    }

    #[test]
    fn delta_carries_only_changed_members() {
        let mut r = Room::new(0, 8);
        r.join("a", "", 0).unwrap();
        r.join("b", "", 0).unwrap();
        r.push(&bin("a", 1, 0, "X", 50.0), 2).unwrap();
        r.push(&bin("b", 1, 0, "X", 70.0), 2).unwrap();
        let (rows, snap) = r.snapshot(2);
        let prev: HashMap<String, MemberRow> =
            rows.iter().map(|m| (m.char.clone(), m.clone())).collect();
        r.push(&bin("a", 2, 1, "X", 50.0), 2).unwrap();
        // 同一秒内缓存会复用旧快照：换到下一秒再取
        let (_, snap2) = r.snapshot(3);
        let d = delta(&snap2, Some((&prev, &snap)), false);
        assert!(!d.full);
        assert!(!d.members.is_empty() && d.members.len() <= 2);
        assert!(d.targets.is_none() || d.targets != snap.targets);
        assert_eq!(delta(&snap, None, false).members.len(), 2);
        assert!(delta(&snap, None, true).members.is_empty());
    }
}
