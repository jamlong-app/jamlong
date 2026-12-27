use criterion::{Criterion, Throughput, criterion_group, criterion_main};
use sim_core::trace::{TraceEvent, TraceHash};
use std::hint::black_box;

fn trace_hash(c: &mut Criterion) {
    const EVENTS: u64 = 100_000;
    let mut group = c.benchmark_group("trace_hash");
    group.throughput(Throughput::Elements(EVENTS));
    group.bench_function("record", |b| {
        b.iter(|| {
            let mut hash = TraceHash::new();
            for i in 0..EVENTS {
                hash.record(black_box(TraceEvent {
                    time: i,
                    element: 1,
                    kind: 2,
                    entity: i,
                }));
            }
            hash.finish()
        });
    });
    group.finish();
}

criterion_group!(benches, trace_hash);
criterion_main!(benches);
