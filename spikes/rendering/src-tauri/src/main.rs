//! Opens the test page, prints what it reports and exits with its result.

use std::process::exit;
use std::thread;
use std::time::Duration;

/// Test options, such as `smoke` or `seconds=3`.
#[tauri::command]
fn query() -> String {
    std::env::var("SPIKE_QUERY").unwrap_or_default()
}

#[tauri::command]
fn progress(line: &str) {
    println!("{line}");
}

#[tauri::command]
fn finish(passed: bool) {
    exit(i32::from(!passed));
}

fn main() {
    thread::spawn(|| {
        thread::sleep(Duration::from_secs(600));
        eprintln!("Timed out: the page sent no report");
        exit(2);
    });
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![query, progress, finish])
        .run(tauri::generate_context!())
        .expect("the test app should start");
}
