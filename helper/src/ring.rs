//! Recent forwarded lines, kept so a page that reconnects can catch up.

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;

#[derive(Debug, Clone)]
pub struct Entry {
    pub seq: u64,
    pub file: Arc<str>,
    pub text: String,
}

pub struct Ring {
    max_bytes: usize,
    bytes: usize,
    next_seq: u64,
    entries: VecDeque<Entry>,
    headers: HashMap<String, Vec<String>>,
}

impl Ring {
    pub fn new(max_bytes: usize) -> Self {
        Ring {
            max_bytes,
            bytes: 0,
            next_seq: 1,
            entries: VecDeque::new(),
            headers: HashMap::new(),
        }
    }

    pub fn set_header(&mut self, file: &str, header: Vec<String>) {
        self.headers.insert(file.to_string(), header);
    }

    pub fn header(&self, file: &str) -> Option<&Vec<String>> {
        self.headers.get(file)
    }

    pub fn headers(&self) -> impl Iterator<Item = (&String, &Vec<String>)> {
        self.headers.iter()
    }

    /// Appends lines of one file and returns the sequence number of the first.
    pub fn push(&mut self, file: &str, lines: Vec<String>) -> u64 {
        let first = self.next_seq;
        let name: Arc<str> = Arc::from(file);
        for text in lines {
            self.bytes += text.len() + 32;
            self.entries.push_back(Entry {
                seq: self.next_seq,
                file: name.clone(),
                text,
            });
            self.next_seq += 1;
        }
        while self.bytes > self.max_bytes {
            match self.entries.pop_front() {
                Some(e) => self.bytes -= e.text.len() + 32,
                None => break,
            }
        }
        first
    }

    /// Entries after `after` (exclusive), and whether some of them were already dropped.
    pub fn since(&self, after: u64) -> (Vec<Entry>, bool) {
        let oldest = self.entries.front().map(|e| e.seq).unwrap_or(self.next_seq);
        let lost = after + 1 < oldest;
        (
            self.entries
                .iter()
                .filter(|e| e.seq > after)
                .cloned()
                .collect(),
            lost,
        )
    }

    pub fn last_seq(&self) -> u64 {
        self.next_seq - 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replays_after_a_sequence_and_reports_loss() {
        let mut r = Ring::new(200);
        r.push("a", vec!["x".repeat(10); 3]);
        let (e, lost) = r.since(1);
        assert_eq!(e.iter().map(|e| e.seq).collect::<Vec<_>>(), vec![2, 3]);
        assert!(!lost);
        for _ in 0..10 {
            r.push("a", vec!["y".repeat(50)]);
        }
        let (e, lost) = r.since(0);
        assert!(lost);
        assert!(e.len() < 13 && e.last().unwrap().seq == r.last_seq());
    }
}
