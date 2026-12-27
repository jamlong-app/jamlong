use criterion::{Criterion, Throughput, criterion_group, criterion_main};
use sim_script::{Limits, ScriptHost, Value};
use std::hint::black_box;

fn calls(c: &mut Criterion) {
    let limits = Limits {
        memory_bytes: 16 << 20,
        interrupt_checks: 1_000_000,
    };
    let host = ScriptHost::new(limits, &[]).unwrap();
    let mut group = c.benchmark_group("script");
    group.throughput(Throughput::Elements(1));
    for (name, source) in [
        (
            "formula",
            "local x = ... if x > 5 then return x * 2 + 1 end return x / 2",
        ),
        (
            "200-step loop",
            "local x = ... for i = 1, 200 do x = x * 0.5 + i end return x",
        ),
    ] {
        let script = host.compile(name, source).unwrap();
        group.bench_function(name, |b| {
            b.iter(|| host.call(&script, &[Value::Number(black_box(6.0))]));
        });
    }
    group.finish();
}

criterion_group!(benches, calls);
criterion_main!(benches);
