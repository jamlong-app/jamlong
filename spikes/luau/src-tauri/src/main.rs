//! Opens the test page, prints its report and exits with its result.

use std::process::exit;
use std::thread;
use std::time::Duration;

#[tauri::command]
fn finish(passed: bool, text: &str) {
    println!("{text}");
    exit(i32::from(!passed));
}

fn main() {
    thread::spawn(|| {
        thread::sleep(Duration::from_secs(180));
        eprintln!("Timed out: the page sent no report");
        exit(2);
    });
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![finish])
        .run(tauri::generate_context!())
        .expect("the test app should start");
}
