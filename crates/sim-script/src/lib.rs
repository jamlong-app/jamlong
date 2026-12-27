//! Runs Luau scripts from untrusted models, with limits that are repeatable.
//!
//! No `mlua` type appears in the public interface, so another language could
//! replace Luau without touching the engine.

#[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
mod browser;
mod math;

use mlua::chunk::ChunkMode;
use mlua::{Lua, MultiValue, VmState};
use std::cell::{Cell, RefCell};
use std::fmt;
use std::rc::Rc;

/// Everything else is removed, so a new Luau version cannot add access silently.
const ALLOWED_GLOBALS: &[&str] = &[
    "assert",
    "bit32",
    "buffer",
    "error",
    "getmetatable",
    "ipairs",
    "math",
    "next",
    "pairs",
    "pcall",
    "rawequal",
    "rawget",
    "rawlen",
    "rawset",
    "select",
    "setmetatable",
    "string",
    "table",
    "tonumber",
    "tostring",
    "type",
    "typeof",
    "unpack",
    "utf8",
    "vector",
    "xpcall",
];

/// Prepares the C++ runtime. Call once, before anything else in this crate.
/// Only the browser build needs it; elsewhere it does nothing.
pub fn init_runtime() {
    #[cfg(all(target_arch = "wasm32", target_os = "unknown"))]
    browser::init_runtime();
}

#[derive(Clone, Copy, Debug)]
pub struct Limits {
    pub memory_bytes: usize,
    /// Loop iterations and function calls allowed in one call. Counting these
    /// instead of time makes a stop happen at the same point on every machine.
    pub interrupt_checks: u64,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Nil,
    Bool(bool),
    Number(f64),
    Text(String),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ErrorKind {
    Syntax,
    Runtime,
    TimeLimit,
    MemoryLimit,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ScriptError {
    pub kind: ErrorKind,
    pub message: String,
}

impl fmt::Display for ScriptError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for ScriptError {}

/// Where `math.random` gets its bits: the random stream of the block that runs
/// the script. Each call of `math.random` takes exactly one value.
pub type Random = Box<dyn FnMut() -> u64>;

/// A Rust function that scripts can call by name.
pub struct HostFunction {
    pub name: &'static str,
    pub call: fn(&[Value]) -> Result<Value, String>,
}

/// A compiled script. Use it only with the host that compiled it.
pub struct Script(mlua::Function);

#[derive(Default)]
struct Budget {
    left: Cell<u64>,
    exceeded: Cell<bool>,
}

pub struct ScriptHost {
    lua: Lua,
    limits: Limits,
    budget: Rc<Budget>,
    random: Rc<RefCell<Option<Random>>>,
    /// Collect garbage when a call ends with more memory than this in use.
    collect_above: Cell<usize>,
}

impl ScriptHost {
    pub fn new(limits: Limits, functions: &[HostFunction]) -> Result<Self, ScriptError> {
        let budget = Rc::new(Budget::default());
        let random = Rc::new(RefCell::new(None));
        let lua = Lua::new();
        prepare(&lua, limits, functions, &budget, &random).map_err(|e| describe(&e))?;
        Ok(Self {
            lua,
            limits,
            budget,
            random,
            collect_above: Cell::new(limits.memory_bytes / 2),
        })
    }

    /// Compiles source text. Bytecode is refused, because it can crash the host.
    /// `name` appears in error messages.
    pub fn compile(&self, name: &str, source: &str) -> Result<Script, ScriptError> {
        self.guard(|| {
            self.lua
                .load(source)
                .set_name(format!("={name}"))
                .set_mode(ChunkMode::Text)
                .into_function()
                .map(Script)
        })
    }

    pub fn call(&self, script: &Script, args: &[Value]) -> Result<Value, ScriptError> {
        self.guard(|| {
            let args = args
                .iter()
                .map(|v| to_lua(&self.lua, v))
                .collect::<mlua::Result<MultiValue>>()?;
            from_lua(&script.0.call::<mlua::Value>(args)?)
        })
    }

    /// Like [`Self::call`], for a script that may use `math.random`.
    pub fn call_with_random(
        &self,
        script: &Script,
        args: &[Value],
        random: Random,
    ) -> (Result<Value, ScriptError>, Random) {
        *self.random.borrow_mut() = Some(random);
        let result = self.call(script, args);
        let random = self.random.borrow_mut().take();
        (result, random.expect("only this function takes the source"))
    }

    #[must_use]
    pub fn used_memory(&self) -> usize {
        self.lua.used_memory()
    }

    fn guard<T>(&self, run: impl FnOnce() -> mlua::Result<T>) -> Result<T, ScriptError> {
        self.budget.left.set(self.limits.interrupt_checks);
        self.budget.exceeded.set(false);
        let result = run();
        self.make_room();
        // Checked first, because a script can catch the error with `pcall`.
        if self.budget.exceeded.get() {
            return Err(ScriptError {
                kind: ErrorKind::TimeLimit,
                message: format!(
                    "The script ran for too long (more than {} steps)",
                    self.limits.interrupt_checks
                ),
            });
        }
        result.map_err(|e| describe(&e))
    }

    /// Luau does not collect garbage when it reaches the memory limit, so one
    /// greedy script would make every later one fail.
    fn make_room(&self) {
        if self.lua.used_memory() <= self.collect_above.get() {
            return;
        }
        // An error here means the limit is still reached; the next call reports it.
        // The second pass frees what the first one only marked.
        let _ = self.lua.gc_collect();
        let _ = self.lua.gc_collect();
        // Rise with the live data, so a large model does not collect on every call.
        let limit = self.limits.memory_bytes;
        self.collect_above
            .set(self.lua.used_memory().midpoint(limit).max(limit / 2));
    }
}

fn prepare(
    lua: &Lua,
    limits: Limits,
    functions: &[HostFunction],
    budget: &Rc<Budget>,
    random: &Rc<RefCell<Option<Random>>>,
) -> mlua::Result<()> {
    let globals = lua.globals();
    let names = globals
        .pairs::<mlua::Value, mlua::Value>()
        .map(|pair| pair.map(|(name, _)| name))
        .collect::<mlua::Result<Vec<_>>>()?;
    for name in names {
        let allowed = name
            .as_string()
            .is_some_and(|n| ALLOWED_GLOBALS.iter().any(|a| n.as_bytes() == a.as_bytes()));
        if !allowed {
            globals.set(name, mlua::Value::Nil)?;
        }
    }
    for function in functions {
        let call = function.call;
        globals.set(
            function.name,
            lua.create_function(move |lua, args: MultiValue| {
                let args = args
                    .iter()
                    .map(from_lua)
                    .collect::<mlua::Result<Vec<_>>>()?;
                let result = call(&args).map_err(mlua::Error::runtime)?;
                to_lua(lua, &result)
            })?,
        )?;
    }
    let math = globals.get::<mlua::Table>("math")?;
    math.set("randomseed", mlua::Value::Nil)?;
    let random = Rc::clone(random);
    math.set(
        "random",
        lua.create_function(move |_, (a, b): (Option<f64>, Option<f64>)| {
            let mut random = random.borrow_mut();
            let next = random.as_mut().ok_or_else(|| {
                mlua::Error::runtime("math.random is not available in this script")
            })?;
            random_number(next, a, b).map_err(mlua::Error::runtime)
        })?,
    )?;
    lua.sandbox(true)?;
    // The sandbox gives scripts a writable copy that later scripts would see.
    lua.globals().set_readonly(true);
    let budget = Rc::clone(budget);
    lua.set_interrupt(move |_| match budget.left.get().checked_sub(1) {
        Some(left) => {
            budget.left.set(left);
            Ok(VmState::Continue)
        }
        None => {
            budget.exceeded.set(true);
            Err(mlua::Error::runtime("the script ran for too long"))
        }
    });
    lua.set_memory_limit(limits.memory_bytes)?;
    Ok(())
}

/// The three forms of `math.random`: a fraction, 1 to `a`, and `a` to `b`.
fn random_number(next: &mut Random, a: Option<f64>, b: Option<f64>) -> Result<f64, &'static str> {
    const LARGEST: f64 = 9_007_199_254_740_992.0; // 2^53, above which integers have gaps

    let (low, high) = match (a, b) {
        (None, _) => return Ok((next() >> 11) as f64 / LARGEST),
        (Some(high), None) => (1.0, high),
        (Some(low), Some(high)) => (low, high),
    };
    if low.fract() != 0.0 || high.fract() != 0.0 || low.abs() > LARGEST || high.abs() > LARGEST {
        return Err("math.random needs whole numbers");
    }
    if low > high {
        return Err("math.random needs a range that is not empty");
    }
    let (low, high) = (low as i64, high as i64);
    let count = (high - low) as u64 + 1;
    // The high half of the product spreads 64 random bits evenly over the range.
    let offset = (u128::from(next()) * u128::from(count)) >> 64;
    Ok((low + offset as i64) as f64)
}

fn to_lua(lua: &Lua, value: &Value) -> mlua::Result<mlua::Value> {
    Ok(match value {
        Value::Nil => mlua::Value::Nil,
        Value::Bool(b) => mlua::Value::Boolean(*b),
        Value::Number(n) => mlua::Value::Number(*n),
        Value::Text(s) => mlua::Value::String(lua.create_string(s)?),
    })
}

fn from_lua(value: &mlua::Value) -> mlua::Result<Value> {
    Ok(match value {
        mlua::Value::Nil => Value::Nil,
        mlua::Value::Boolean(b) => Value::Bool(*b),
        mlua::Value::Integer(n) => Value::Number(*n as f64),
        mlua::Value::Number(n) => Value::Number(*n),
        mlua::Value::String(s) => Value::Text(s.to_str()?.to_owned()),
        other => {
            return Err(mlua::Error::runtime(format!(
                "a {} cannot be passed between a script and the engine",
                other.type_name()
            )));
        }
    })
}

fn describe(error: &mlua::Error) -> ScriptError {
    let (kind, message) = match error {
        mlua::Error::CallbackError { cause, .. } => return describe(cause),
        mlua::Error::SyntaxError { message, .. } => (ErrorKind::Syntax, message.clone()),
        mlua::Error::MemoryError(_) => (
            ErrorKind::MemoryLimit,
            "The script used too much memory".to_owned(),
        ),
        mlua::Error::RuntimeError(message) => (ErrorKind::Runtime, message.clone()),
        other => (ErrorKind::Runtime, other.to_string()),
    };
    let message = message.split("\nstack traceback").next().unwrap_or("");
    ScriptError {
        kind,
        message: message.trim_end().to_owned(),
    }
}
