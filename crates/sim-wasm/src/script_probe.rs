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

type Check = (String, Result<Value, ErrorKind>);

fn checks() -> Vec<Check> {
    let nested = |count: usize, open: &str, close: &str| {
        format!("return {}1{}", open.repeat(count), close.repeat(count))
    };
    // The kinds that need the most stack, far above the limit and just below it.
    let brackets = nested(100_000, "(", ")");
    let calls = nested(100_000, "f(", ")");
    let functions = nested(100_000, "f(function() return ", " end)");
    let deepest_brackets = nested(32, "(", ")");
    let deepest_functions = format!(
        "local f = type {}",
        nested(12, "f(function() return ", " end)")
    );
    let elseif = format!(
        "if false then {} end return 1",
        "elseif false then ".repeat(97)
    );
    let checks: [(&str, Result<Value, ErrorKind>); 23] = [
        ("return 6 * 7", Ok(Value::Number(42.0))),
        ("return label(3)", Ok(Value::Text("item 3".to_owned()))),
        ("return (pcall(error, 'x'))", Ok(Value::Bool(false))),
        ("error('boom')", Err(ErrorKind::Runtime)),
        ("label('x')", Err(ErrorKind::Runtime)),
        ("return (pcall(label, 'x'))", Ok(Value::Bool(false))),
        ("local =", Err(ErrorKind::Syntax)),
        (&brackets, Err(ErrorKind::Syntax)),
        (&calls, Err(ErrorKind::Syntax)),
        (&functions, Err(ErrorKind::Syntax)),
        (&deepest_brackets, Ok(Value::Number(1.0))),
        (&deepest_functions, Ok(Value::Text("function".to_owned()))),
        (&elseif, Ok(Value::Number(1.0))),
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
            "local function f() return (xpcall(f, f)) end return type(f())",
            Ok(Value::Text("boolean".to_owned())),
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
    checks
        .map(|(source, expected)| (source.to_owned(), expected))
        .into()
}

/// Every check uses one host, so each also proves that the host survived the last.
///
/// JavaScript starts them one by one, so that it knows which one stopped the engine.
/// `run` returns no text: the code that `wasm-bindgen` generates to free a text would
/// replace the browser's own error with "Module terminated".
#[wasm_bindgen]
pub struct ScriptChecks {
    host: ScriptHost,
    checks: Vec<Check>,
    failures: String,
}

#[wasm_bindgen]
impl ScriptChecks {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Result<Self, String> {
        Ok(Self {
            host: new_host().map_err(|e| e.to_string())?,
            checks: checks(),
            failures: String::new(),
        })
    }

    #[wasm_bindgen(getter)]
    #[must_use]
    pub fn count(&self) -> usize {
        self.checks.len()
    }

    /// Start of the script's text.
    #[must_use]
    pub fn name(&self, index: usize) -> String {
        self.checks[index].0.chars().take(60).collect()
    }

    pub fn run(&mut self, index: usize) {
        let run = |source: &str| {
            let script = self.host.compile("check", source)?;
            self.host.call(&script, &[])
        };
        let (source, expected) = &self.checks[index];
        let actual = run(source).map_err(|e| e.kind);
        let after = run("return 'alive'");
        if actual != *expected || after != Ok(Value::Text("alive".to_owned())) {
            let name = self.name(index);
            self.failures += &format!("{name}: {actual:?}, then {after:?}\n");
        }
    }

    /// One line per failure; empty means that all passed.
    #[wasm_bindgen(getter)]
    #[must_use]
    pub fn failures(&self) -> String {
        self.failures.clone()
    }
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
