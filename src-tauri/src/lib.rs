use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::window::Color;
use tauri::Manager;

/// The dark canvas colour, the default theme. Matches
/// `THEME_COLORS.dark.background` in `src/store/settingsStore.ts`.
const DARK_BACKGROUND: Color = Color(0x0f, 0x11, 0x17, 0xff);

/// How long the hidden window waits for the page before showing itself anyway.
const REVEAL_FALLBACK: Duration = Duration::from_millis(3000);

static WINDOW_SHOWN: AtomicBool = AtomicBool::new(false);

// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

fn parse_hex_color(value: &str) -> Option<Color> {
    let hex = value.strip_prefix('#')?;
    if hex.len() != 6 {
        return None;
    }
    let channel = |at: usize| u8::from_str_radix(hex.get(at..at + 2)?, 16).ok();
    Some(Color(channel(0)?, channel(2)?, channel(4)?, 0xff))
}

/// A webview shows a blank page (white, or dark grey on a dark-mode system)
/// until its first frame is drawn, so the window must not be on screen before
/// then. It is created hidden and cloaked. `show_window` shows it while still
/// cloaked, which lets the webview draw without anything reaching the screen,
/// and `uncloak_window` puts the finished frame on screen.
fn show_window(window: &tauri::WebviewWindow, background: Option<&str>) {
    if let Some(color) = background.and_then(parse_hex_color) {
        let _ = window.set_background_color(Some(color));
    }
    if WINDOW_SHOWN.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = window.show();
    let _ = window.set_focus();
    #[cfg(windows)]
    refresh_taskbar_icon(window);
}

/// Cloaking keeps a shown window off the screen while it still draws.
#[cfg(windows)]
fn set_cloaked(window: &tauri::WebviewWindow, cloaked: bool) {
    use std::ffi::c_void;

    use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CLOAK};

    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    // DWMWA_CLOAK takes a Win32 BOOL, which is a 32-bit integer.
    let value: i32 = cloaked.into();
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_CLOAK,
            &value as *const i32 as *const c_void,
            std::mem::size_of::<i32>() as u32,
        );
    }
}

fn uncloak_window(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    set_cloaked(window, false);
    #[cfg(not(windows))]
    let _ = window;
}

/// Called by the page as soon as it knows which theme the splash uses.
#[tauri::command]
fn show_main_window(window: tauri::WebviewWindow, background: Option<String>) {
    show_window(&window, background.as_deref());
}

/// Called by the page once the splash colour has been drawn.
#[tauri::command]
fn reveal_main_window(window: tauri::WebviewWindow) {
    show_window(&window, None);
    uncloak_window(&window);
}

/// Windows draws the taskbar button from a snapshot taken when the button is
/// created. That snapshot stays on the old icon even after the window icon is
/// replaced. Load the brain embedded in the executable and assign it to the
/// window. `refresh_taskbar_icon` redraws the button once the window is shown.
#[cfg(windows)]
fn apply_window_icon(window: &tauri::WebviewWindow) {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{HINSTANCE, LPARAM, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        LoadImageW, SendMessageW, SetClassLongPtrW, GCLP_HICON, GCLP_HICONSM, ICON_BIG,
        IMAGE_FLAGS, IMAGE_ICON, LR_DEFAULTSIZE, WM_SETICON,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };

    unsafe {
        let module = GetModuleHandleW(PCWSTR::null())
            .ok()
            .map(|module| HINSTANCE(module.0));
        // 32512 is the numeric id tauri-build uses for the embedded app icon.
        let name = PCWSTR::from_raw(32512usize as *const u16);
        let icon = LoadImageW(module, name, IMAGE_ICON, 256, 256, IMAGE_FLAGS(0))
            .or_else(|_| LoadImageW(module, name, IMAGE_ICON, 0, 0, LR_DEFAULTSIZE));
        let Ok(icon) = icon else {
            return;
        };
        let bits = icon.0 as isize;
        SendMessageW(hwnd, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(bits)));
        SetClassLongPtrW(hwnd, GCLP_HICON, bits);
        SetClassLongPtrW(hwnd, GCLP_HICONSM, bits);
    }
}

/// Remove and re-add the taskbar button so it is drawn with the current icon,
/// now and once more after the shell has settled.
#[cfg(windows)]
fn refresh_taskbar_icon(window: &tauri::WebviewWindow) {
    use std::ffi::c_void;

    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};

    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    unsafe {
        refresh_taskbar_button(hwnd);
    }

    let raw = hwnd.0 as isize;
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(300));
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            refresh_taskbar_button(HWND(raw as *mut c_void));
        }
    });
}

#[cfg(windows)]
unsafe fn refresh_taskbar_button(hwnd: windows::Win32::Foundation::HWND) {
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_SERVER};
    use windows::Win32::UI::Shell::{ITaskbarList, TaskbarList};

    let Ok(taskbar) = CoCreateInstance::<_, ITaskbarList>(&TaskbarList, None, CLSCTX_SERVER) else {
        return;
    };
    if taskbar.HrInit().is_err() {
        return;
    }
    let _ = taskbar.DeleteTab(hwnd);
    let _ = taskbar.AddTab(hwnd);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_background_color(Some(DARK_BACKGROUND));
                #[cfg(windows)]
                {
                    apply_window_icon(&window);
                    set_cloaked(&window, true);
                }

                // The page asks for the window as soon as it has its colour.
                // If that never arrives, show the window regardless.
                std::thread::spawn(move || {
                    std::thread::sleep(REVEAL_FALLBACK);
                    let target = window.clone();
                    let _ = window.run_on_main_thread(move || {
                        show_window(&target, None);
                        uncloak_window(&target);
                    });
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            show_main_window,
            reveal_main_window
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
