//! What a script sees must not depend on memory addresses or garbage collection.

use sim_script::{Limits, ScriptHost, Value};

fn run(source: &str) -> String {
    let limits = Limits {
        memory_bytes: 8 << 20,
        interrupt_checks: 10_000_000,
    };
    let host = ScriptHost::new(limits, &[]).unwrap();
    let script = host.compile("test", source).unwrap();
    match host.call(&script, &[]).unwrap() {
        Value::Text(text) => text,
        other => panic!("{other:?}"),
    }
}

/// The expected text comes from native Linux. Every platform must match it.
#[track_caller]
fn always_gives(source: &str, expected: &str) {
    for _ in 0..3 {
        assert_eq!(run(source), expected);
    }
}

#[test]
fn tables_keyed_by_objects_keep_their_order() {
    always_gives(
        "local t, s = {}, ''
        for i = 1, 6 do t[{}] = i t[function() return i end] = -i end
        for _, i in t do s ..= i .. ' ' end
        return s",
        "2 -2 -1 -4 -3 4 -5 6 -6 3 5 1 ",
    );
}

#[test]
fn garbage_collection_does_not_change_the_order() {
    always_gives(
        "local t = {}
        for i = 1, 5000 do t[{}] = i local junk = {string.rep('x', i % 99)} end
        local hash = 0
        for _, i in t do hash = (hash * 31 + i) % 1000003 end
        return `{hash}`",
        "11579",
    );
}

#[test]
fn printed_objects_show_no_address() {
    let first = run("return tostring({}) .. string.format(' %*', function() end)");
    assert_eq!(
        run("return tostring({}) .. string.format(' %*', function() end)"),
        first
    );
    always_gives("return tostring({}):sub(1, 17)", "table: 0x00000000");
}

#[test]
fn weak_tables_keep_their_contents() {
    always_gives(
        "local t = setmetatable({}, {__mode = 'kv'})
        for i = 1, 1000 do t[{}] = {} end
        for i = 1, 20000 do local junk = {string.rep('x', 100) .. i} end
        local count = 0
        for _ in t do count += 1 end
        return `{count}`",
        "1000",
    );
}
