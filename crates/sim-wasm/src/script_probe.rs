//! Checks and speed tests for scripts, used by `spikes/luau` (milestone 0.2).
//! Remove it when real models can run scripts.

use sim_script::{ErrorKind, HostFunction, Limits, Script, ScriptError, ScriptHost, Value};
use wasm_bindgen::prelude::wasm_bindgen;

const GREEDY: &str = "local t = {} while true do t[#t + 1] = string.rep('x', 1000) .. #t end";

fn new_host() -> Result<ScriptHost, ScriptError> {
    let limits = Limits {
        memory_bytes: 16 << 20,
        interrupt_checks: 1_000_000,
    };
    let label = HostFunction {
        name: "label",
        call: |args| match args {
            [Value::Number(n)] => Ok(Value::Text(format!("item {n}"))),
            _ => Err("label needs one number".to_owned()),
        },
    };
    ScriptHost::new(limits, &[label])
}

/// Runs every check on one host, so each also proves the host survived the last.
/// Returns one line per failure; empty means that all passed.
#[wasm_bindgen(js_name = scriptChecks)]
#[must_use]
pub fn script_checks() -> String {
    let nested = format!("return {}1{}", "(".repeat(100_000), ")".repeat(100_000));
    let checks: [(&str, Result<Value, ErrorKind>); 17] = [
        ("return 6 * 7", Ok(Value::Number(42.0))),
        ("return label(3)", Ok(Value::Text("item 3".to_owned()))),
        ("return (pcall(error, 'x'))", Ok(Value::Bool(false))),
        ("error('boom')", Err(ErrorKind::Runtime)),
        ("label('x')", Err(ErrorKind::Runtime)),
        ("return (pcall(label, 'x'))", Ok(Value::Bool(false))),
        ("local =", Err(ErrorKind::Syntax)),
        (&nested, Err(ErrorKind::Syntax)),
        (
            "local function f() return f() + 1 end return f()",
            Err(ErrorKind::Runtime),
        ),
        (
            "local function f() return (pcall(f)) end return f()",
            // Only the innermost call fails, and the one around it catches that.
            Ok(Value::Bool(true)),
        ),
        (
            "local t = setmetatable({}, {__index = function(t, k) return t[k] end}) return t.x",
            Err(ErrorKind::Runtime),
        ),
        (
            "local function f() table.sort({2, 1}, function(a, b) f() return a < b end) end f()",
            Err(ErrorKind::Runtime),
        ),
        (
            "local t t = setmetatable({}, {__tostring = function() return tostring(t) end})
            return tostring(t)",
            Err(ErrorKind::Runtime),
        ),
        ("while true do end", Err(ErrorKind::TimeLimit)),
        (
            "return string.find(string.rep('a', 200000), '.-.-.-.-b')",
            Err(ErrorKind::TimeLimit),
        ),
        (GREEDY, Err(ErrorKind::MemoryLimit)),
        ("return type(os)", Ok(Value::Text("nil".to_owned()))),
    ];
    let host = match new_host() {
        Ok(host) => host,
        Err(error) => return format!("could not start: {error}"),
    };
    let run = |source: &str| {
        let script = host.compile("check", source)?;
        host.call(&script, &[])
    };
    let mut failures = String::new();
    for (source, expected) in &checks {
        let actual = run(source).map_err(|e| e.kind);
        let after = run("return 'alive'");
        if actual != *expected || after != Ok(Value::Text("alive".to_owned())) {
            let source: String = source.chars().take(60).collect();
            failures += &format!("{source}: {actual:?}, then {after:?}\n");
        }
    }
    failures
}

/// One compiled script that JavaScript can call many times.
#[wasm_bindgen]
pub struct ScriptProbe {
    host: ScriptHost,
    script: Script,
}

#[wasm_bindgen]
impl ScriptProbe {
    #[wasm_bindgen(constructor)]
    pub fn new(source: &str) -> Result<Self, String> {
        let host = new_host().map_err(|e| e.to_string())?;
        let script = host.compile("probe", source).map_err(|e| e.to_string())?;
        Ok(Self { host, script })
    }

    /// One call from JavaScript, with text both ways.
    pub fn call(&self, number: f64, text: &str) -> Result<String, String> {
        let args = [Value::Number(number), Value::Text(text.to_owned())];
        match self.host.call(&self.script, &args) {
            Ok(Value::Text(text)) => Ok(text),
            Ok(other) => Err(format!("expected text, got {other:?}")),
            Err(error) => Err(error.to_string()),
        }
    }

    /// Calls the script `count` times with 0 to 9 and adds up the results.
    pub fn sum(&self, count: u32) -> Result<f64, String> {
        let mut sum = 0.0;
        for i in 0..count {
            let args = [Value::Number(f64::from(i % 10))];
            match self.host.call(&self.script, &args) {
                Ok(Value::Number(n)) => sum += n,
                Ok(other) => return Err(format!("expected a number, got {other:?}")),
                Err(error) => return Err(error.to_string()),
            }
        }
        Ok(sum)
    }

    #[wasm_bindgen(js_name = usedMemory)]
    #[must_use]
    pub fn used_memory(&self) -> f64 {
        self.host.used_memory() as f64
    }
}
