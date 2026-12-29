//! Fixed links between agents: who knows whom, all through a run.

use crate::program::Contacts;
use crate::random::Stream;

/// Links of agents that are numbered from 0. Each link is there from both sides.
pub(super) struct Network {
    pub known: Vec<Vec<u32>>,
    /// How many links there are.
    count: u64,
}

/// A number from 0 up to, but not including, `count`.
pub(super) fn pick(stream: &mut Stream, count: usize) -> usize {
    // Never the number itself, also if the product is rounded up.
    ((stream.uniform() * count as f64) as usize).min(count - 1)
}

impl Network {
    /// Nobody has fixed links to those that are near, or to everyone.
    pub fn new(contacts: Contacts, agents: u32, stream: &mut Stream) -> Self {
        let mut network = Self {
            known: vec![Vec::new(); agents as usize],
            count: 0,
        };
        match contacts {
            Contacts::Near { .. } | Contacts::Everyone => {}
            Contacts::Random { links } => network.link_at_random(links, stream),
            Contacts::Ring { links, rewired } => {
                network.link_ring(links);
                if rewired > 0.0 {
                    network.rewire(links, rewired, stream);
                }
            }
            Contacts::Hubs { links } => network.grow(links, stream),
        }
        network
    }

    fn agents(&self) -> u32 {
        self.known.len() as u32
    }

    fn knows(&self, a: u32, b: u32) -> bool {
        let (a, b) = if self.known[a as usize].len() > self.known[b as usize].len() {
            (b, a)
        } else {
            (a, b)
        };
        self.known[a as usize].contains(&b)
    }

    /// False if they are the same, or know each other already.
    fn link(&mut self, a: u32, b: u32) -> bool {
        if a == b || self.knows(a, b) {
            return false;
        }
        self.known[a as usize].push(b);
        self.known[b as usize].push(a);
        self.count += 1;
        true
    }

    fn cut(&mut self, a: u32, b: u32) {
        self.known[a as usize].retain(|&it| it != b);
        self.known[b as usize].retain(|&it| it != a);
        self.count -= 1;
    }

    /// Any set of pairs of the right size is equally likely (Erdős and Rényi).
    fn link_at_random(&mut self, links: u32, stream: &mut Stream) {
        let agents = u64::from(self.agents());
        let pairs = agents * agents.saturating_sub(1) / 2;
        let wanted = (agents * u64::from(links) / 2).min(pairs);
        let two = |stream: &mut Stream| {
            let of = agents as usize;
            (pick(stream, of) as u32, pick(stream, of) as u32)
        };
        if wanted * 2 <= pairs {
            while self.count < wanted {
                let (a, b) = two(stream);
                self.link(a, b);
            }
            return;
        }
        // It is quicker to choose those that are missing.
        for a in 0..self.agents() {
            self.known[a as usize] = (0..self.agents()).filter(|&b| b != a).collect();
        }
        self.count = pairs;
        while self.count > wanted {
            let (a, b) = two(stream);
            if a != b && self.knows(a, b) {
                self.cut(a, b);
            }
        }
    }

    /// Half of the links go to the next ones, and half to the ones before.
    fn link_ring(&mut self, links: u32) {
        let agents = self.agents();
        for step in 1..=links / 2 {
            for a in 0..agents {
                self.link(a, (a + step) % agents);
            }
        }
    }

    /// The far end of some links goes anywhere (Watts and Strogatz).
    fn rewire(&mut self, links: u32, share: f64, stream: &mut Stream) {
        let agents = self.agents();
        for step in 1..=links / 2 {
            for a in 0..agents {
                let b = (a + step) % agents;
                let is_full = self.known[a as usize].len() as u32 + 1 >= agents;
                if stream.uniform() >= share || is_full || !self.knows(a, b) {
                    continue;
                }
                self.cut(a, b);
                // Somebody is left whom it does not know, since it is not full.
                while !self.link(a, pick(stream, agents as usize) as u32) {}
            }
        }
    }

    /// One after the other joins, and links to those that have many links
    /// already (Barabási and Albert).
    fn grow(&mut self, links: u32, stream: &mut Stream) {
        let first = self.agents().min(links + 1);
        // Each agent stands here once for each of its links.
        let mut ends = Vec::new();
        for a in 0..first {
            for b in a + 1..first {
                self.link(a, b);
                ends.extend([a, b]);
            }
        }
        for a in first..self.agents() {
            let before = ends.len();
            let mut left = links;
            while left > 0 {
                let b = ends[pick(stream, before)];
                if self.link(a, b) {
                    ends.extend([a, b]);
                    left -= 1;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::StreamKey;

    fn network(contacts: Contacts, agents: u32) -> Network {
        let mut stream = Stream::new(StreamKey {
            seed: 42,
            replication: 0,
            element: "town",
            purpose: "contacts",
        });
        let network = Network::new(contacts, agents, &mut stream);
        // Whatever the kind: both sides know of a link, and nobody has two to
        // the same one.
        let mut ends = 0;
        for (a, known) in (0..).zip(&network.known) {
            let mut sorted = known.clone();
            sorted.sort_unstable();
            sorted.dedup();
            assert_eq!(sorted.len(), known.len());
            assert!(!known.contains(&a));
            assert!((known.iter()).all(|&b| network.known[b as usize].contains(&a)));
            ends += known.len() as u64;
        }
        assert_eq!(ends, network.count * 2);
        network
    }

    /// Steps from the first agent to the others on average, and how many of
    /// them it can reach.
    fn distance(network: &Network) -> (f64, usize) {
        let mut far = vec![None; network.known.len()];
        far[0] = Some(0_u32);
        let mut next = std::collections::VecDeque::from([0_u32]);
        while let Some(at) = next.pop_front() {
            let steps = far[at as usize].expect("it was reached");
            for &other in &network.known[at as usize] {
                if far[other as usize].is_none() {
                    far[other as usize] = Some(steps + 1);
                    next.push_back(other);
                }
            }
        }
        let reached: Vec<_> = far.into_iter().flatten().collect();
        let sum: u32 = reached.iter().sum();
        (f64::from(sum) / (reached.len() - 1) as f64, reached.len())
    }

    #[test]
    fn random_links_have_the_right_average() {
        let sparse = network(Contacts::Random { links: 6 }, 1000);
        assert_eq!(sparse.count, 3000);
        // How many links agents have follows a Poisson distribution, where the
        // variance is the average.
        let square = |known: &Vec<u32>| {
            let off = known.len() as f64 - 6.0;
            off * off
        };
        let variance = sparse.known.iter().map(square).sum::<f64>() / 1000.0;
        assert!((5.0..7.0).contains(&variance), "{variance}");
        // Most pairs, and all of them.
        assert_eq!(network(Contacts::Random { links: 7 }, 10).count, 35);
        assert_eq!(network(Contacts::Random { links: 9 }, 10).count, 45);
    }

    #[test]
    fn a_ring_is_regular() {
        let ring = Contacts::Ring {
            links: 4,
            rewired: 0.0,
        };
        let found = network(ring, 100);
        assert!(found.known.iter().all(|it| it.len() == 4));
        // On each side it is 1, 1, 2, 2 and so on, up to 25, 25 with one in common.
        let (steps, reached) = distance(&found);
        assert_eq!(reached, 100);
        assert!((steps - 1275.0 / 99.0).abs() < 1e-9, "{steps}");
        // Everybody is a neighbour.
        assert_eq!(network(ring, 5).count, 10);
    }

    #[test]
    fn a_small_world_is_much_smaller() {
        let world = |rewired| network(Contacts::Ring { links: 6, rewired }, 1000);
        let (ring, small) = (world(0.0), world(0.1));
        assert_eq!(ring.count, small.count);
        let (far, near) = (distance(&ring).0, distance(&small).0);
        assert!(far > 80.0 && near < 8.0, "{far} {near}");
        let moved = |it: &Network| {
            let is_far = |a: u32, b: u32| (a + 1000 - b) % 1000 > 3 && (b + 1000 - a) % 1000 > 3;
            let links = (0..).zip(&it.known);
            let far = links.map(|(a, known)| known.iter().filter(|&&b| is_far(a, b)).count());
            far.sum::<usize>() / 2
        };
        assert_eq!(moved(&ring), 0);
        // A tenth of 3000 links.
        assert!((250..350).contains(&moved(&small)), "{}", moved(&small));
    }

    #[test]
    fn hubs_have_many_links() {
        let hubs = network(Contacts::Hubs { links: 2 }, 5000);
        // A triangle, and then two for each.
        assert_eq!(hubs.count, 3 + 4997 * 2);
        let mut degrees: Vec<_> = hubs.known.iter().map(Vec::len).collect();
        degrees.sort_unstable_by(|a, b| b.cmp(a));
        assert!(degrees[0] > 100, "{}", degrees[0]);
        assert_eq!(degrees[4999], 2);
        // 2m(m + 1) / (k(k + 1)(k + 2)) have k links: half of them have 2, and
        // a fifth has 3.
        let share = |k| degrees.iter().filter(|&&it| it == k).count() as f64 / 5000.0;
        assert!((share(2) - 0.5).abs() < 0.03, "{}", share(2));
        assert!((share(3) - 0.2).abs() < 0.02, "{}", share(3));
        assert_eq!(network(Contacts::Hubs { links: 4 }, 3).count, 3);
    }
}
