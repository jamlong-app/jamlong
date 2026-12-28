//! Portable transcendental maths.
//!
//! The std versions give different bits on different platforms, which can reorder
//! events. Everything here goes through one pinned software implementation.

macro_rules! unary {
    ($($name:ident => $imp:ident),* $(,)?) => {
        $(#[must_use] pub fn $name(x: f64) -> f64 { libm::$imp(x) })*
    };
}

unary! {
    exp => exp, exp2 => exp2, exp_m1 => expm1,
    ln => log, ln_1p => log1p, log2 => log2, log10 => log10,
    cbrt => cbrt,
    sin => sin, cos => cos, tan => tan,
    asin => asin, acos => acos, atan => atan,
    sinh => sinh, cosh => cosh, tanh => tanh,
    asinh => asinh, acosh => acosh, atanh => atanh,
    gamma => tgamma, ln_gamma => lgamma,
}

#[must_use]
pub fn pow(x: f64, y: f64) -> f64 {
    libm::pow(x, y)
}

#[must_use]
pub fn atan2(y: f64, x: f64) -> f64 {
    libm::atan2(y, x)
}

#[must_use]
pub fn hypot(x: f64, y: f64) -> f64 {
    libm::hypot(x, y)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::{E, LN_2, PI};

    fn close(a: f64, b: f64) {
        assert!((a - b).abs() <= 1e-15 * b.abs().max(1.0), "{a} != {b}");
    }

    #[test]
    fn matches_known_values() {
        close(exp(1.0), E);
        close(ln(2.0), LN_2);
        close(ln(exp(3.0)), 3.0);
        close(sin(PI / 6.0), 0.5);
        close(cos(PI / 3.0), 0.5);
        close(atan2(1.0, 1.0), PI / 4.0);
        close(pow(2.0, 10.0), 1024.0);
        close(hypot(3.0, 4.0), 5.0);
        close(cbrt(27.0), 3.0);
        close(gamma(5.0), 24.0);
        close(gamma(0.5), PI.sqrt());
        close(ln_gamma(5.0), ln(24.0));
    }
}
