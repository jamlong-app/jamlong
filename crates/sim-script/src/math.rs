//! The maths functions that Luau calls instead of the C library's. See
//! `vendor/luau0-src/jamlong/maths.h`.
//!
//! These are the same pinned `libm` functions as `sim_core::math`, which this
//! crate cannot use because `sim-core` depends on it.

macro_rules! export {
    ($($name:literal => $imp:ident($($arg:ident),+)),* $(,)?) => {
        $(
            #[unsafe(export_name = $name)]
            extern "C" fn $imp($($arg: f64),+) -> f64 {
                libm::$imp($($arg),+)
            }
        )*
    };
}

export! {
    "jamlong_acos" => acos(x),
    "jamlong_asin" => asin(x),
    "jamlong_atan" => atan(x),
    "jamlong_atan2" => atan2(y, x),
    "jamlong_cos" => cos(x),
    "jamlong_cosh" => cosh(x),
    "jamlong_exp" => exp(x),
    "jamlong_log" => log(x),
    "jamlong_log10" => log10(x),
    "jamlong_log2" => log2(x),
    "jamlong_pow" => pow(x, y),
    "jamlong_sin" => sin(x),
    "jamlong_sinh" => sinh(x),
    "jamlong_tan" => tan(x),
    "jamlong_tanh" => tanh(x),
}
