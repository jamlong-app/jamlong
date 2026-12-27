//! Native half of `pnpm test:golden`. The WASM half is scripts/golden-wasm.mjs.

#[test]
fn self_check_matches_golden() {
    let golden = include_str!("../../sim-core/goldens/self_check.txt").trim();
    assert_eq!(sim_wasm::self_check_hash(), golden);
}
