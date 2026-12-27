//! Glue that lets Rust and C++ share one module on `wasm32-unknown-unknown`.

use std::alloc::{GlobalAlloc, Layout};
use std::ffi::c_void;
use std::ptr::null_mut;

unsafe extern "C" {
    fn posix_memalign(ptr: *mut *mut c_void, align: usize, size: usize) -> i32;
    fn free(ptr: *mut c_void);
    fn __wasm_call_ctors();
}

/// Rust and the C library must share one allocator, or both would manage the
/// same memory. From the `mlua` WASM test crate.
struct CAllocator;

unsafe impl GlobalAlloc for CAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let mut ptr = null_mut();
        let align = layout.align().max(size_of::<usize>());
        match unsafe { posix_memalign(&raw mut ptr, align, layout.size()) } {
            0 => ptr.cast(),
            _ => null_mut(),
        }
    }

    unsafe fn dealloc(&self, ptr: *mut u8, _: Layout) {
        unsafe { free(ptr.cast()) };
    }
}

#[global_allocator]
static ALLOCATOR: CAllocator = CAllocator;

pub fn init_runtime() {
    // Runs the C++ static constructors. Calling them here also stops the linker
    // from wrapping every export in code that would run them on each call.
    unsafe { __wasm_call_ctors() };
}

/// The system calls that the C library would otherwise import from JavaScript.
/// There are no files and no environment, and the clock stands still so that
/// every run is the same. `scripts/build-wasm.mjs` fails if one is missing.
mod system_calls {
    const SUCCESS: i32 = 0;
    const BAD_FILE: i32 = 8;

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_clock_time_get")]
    unsafe extern "C" fn clock_time_get(_clock: i32, _precision: i64, time: *mut u64) -> i32 {
        unsafe { time.write(0) };
        SUCCESS
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_environ_sizes_get")]
    unsafe extern "C" fn environ_sizes_get(count: *mut u32, bytes: *mut u32) -> i32 {
        unsafe {
            count.write(0);
            bytes.write(0);
        }
        SUCCESS
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_environ_get")]
    extern "C" fn environ_get(_entries: i32, _buffer: i32) -> i32 {
        SUCCESS
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_fd_close")]
    extern "C" fn fd_close(_file: i32) -> i32 {
        BAD_FILE
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_fd_fdstat_get")]
    extern "C" fn fd_fdstat_get(_file: i32, _status: i32) -> i32 {
        BAD_FILE
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_fd_seek")]
    extern "C" fn fd_seek(_file: i32, _offset: i64, _whence: i32, _position: i32) -> i32 {
        BAD_FILE
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_fd_write")]
    extern "C" fn fd_write(_file: i32, _parts: i32, _count: i32, _written: i32) -> i32 {
        BAD_FILE
    }

    #[unsafe(export_name = "__imported_wasi_snapshot_preview1_proc_exit")]
    extern "C" fn proc_exit(_code: i32) -> ! {
        core::arch::wasm32::unreachable()
    }
}
