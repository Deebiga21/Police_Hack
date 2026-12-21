use reqwest::blocking::Client;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

pub struct ManagedProcesses {
    pub ollama_child: Mutex<Option<Child>>,
    pub sidecar_child: Mutex<Option<Child>>,
}

impl Default for ManagedProcesses {
    fn default() -> Self {
        Self {
            ollama_child: Mutex::new(None),
            sidecar_child: Mutex::new(None),
        }
    }
}

fn spawn_silent(program: &Path, args: &[&str], cwd: Option<&Path>, envs: &[(&str, &str)]) -> std::io::Result<Child> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    for (k, v) in envs {
        cmd.env(k, v);
    }
    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd.spawn()
}

fn find_repo_root() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.clone());
        if let Some(p) = cwd.parent() {
            candidates.push(p.to_path_buf());
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            candidates.push(anc.to_path_buf());
        }
    }
    candidates.into_iter().find(|dir| dir.join("sidecar").join("main.py").is_file())
}

fn has_ollama_runtime_beside(bin: &Path) -> bool {
    bin.parent()
        .map(|dir| dir.join("lib").join("ollama").is_dir())
        .unwrap_or(false)
}

fn resolve_ollama_binary() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("ollama.exe");
            if bundled.is_file() && has_ollama_runtime_beside(&bundled) {
                return bundled;
            }
            let tripled = dir.join("binaries").join("ollama-x86_64-pc-windows-msvc.exe");
            if tripled.is_file() && has_ollama_runtime_beside(&tripled) {
                return tripled;
            }
        }
    }
    if let Some(root) = find_repo_root() {
        let dev_bin = root
            .join("src-tauri")
            .join("binaries")
            .join("ollama-x86_64-pc-windows-msvc.exe");
        if dev_bin.is_file() && has_ollama_runtime_beside(&dev_bin) {
            return dev_bin;
        }
    }
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let installed = PathBuf::from(local_app_data)
            .join("Programs")
            .join("Ollama")
            .join("ollama.exe");
        if installed.is_file() {
            return installed;
        }
    }
    PathBuf::from("ollama")
}

pub fn ensure_ollama_running(state: &ManagedProcesses) {
    let client = match Client::builder().timeout(Duration::from_millis(1500)).build() {
        Ok(c) => c,
        Err(_) => return,
    };
    if client
        .get("http://127.0.0.1:11434/api/tags")
        .send()
        .map(|r| r.status().is_success())
        .unwrap_or(false)
    {
        return;
    }

    let bin = resolve_ollama_binary();
    if let Ok(child) = spawn_silent(&bin, &["serve"], None, &[]) {
        if let Ok(mut guard) = state.ollama_child.lock() {
            *guard = Some(child);
        }
    }
}

pub fn ensure_sidecar_token() -> String {
    std::env::var("KAVALAN_SIDECAR_TOKEN")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            let tok = uuid::Uuid::new_v4().simple().to_string();
            // SAFETY: called once during single-threaded Tauri startup before workers spawn.
            unsafe {
                std::env::set_var("KAVALAN_SIDECAR_TOKEN", &tok);
            }
            tok
        })
}

pub fn ensure_sidecar_running(state: &ManagedProcesses) {
    let token = ensure_sidecar_token();

    let client = match Client::builder().timeout(Duration::from_millis(1500)).build() {
        Ok(c) => c,
        Err(_) => return,
    };
    let healthy = client
        .get("http://127.0.0.1:8765/health")
        .header("X-Kavalan-Token", &token)
        .send()
        .map(|r| r.status().is_success())
        .unwrap_or(false);
    if healthy {
        return;
    }

    let Some(root) = find_repo_root() else {
        return;
    };
    let sidecar_dir = root.join("sidecar");
    let venv_python = sidecar_dir.join(".venv").join("Scripts").join("python.exe");
    let python_bin = if venv_python.is_file() {
        venv_python
    } else {
        PathBuf::from("python")
    };

    if let Ok(child) = spawn_silent(
        &python_bin,
        &["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8765"],
        Some(&sidecar_dir),
        &[("KAVALAN_SIDECAR_TOKEN", &token)],
    ) {
        if let Ok(mut guard) = state.sidecar_child.lock() {
            *guard = Some(child);
        }
    }
}

pub fn terminate_children(state: &ManagedProcesses) {
    for slot in [&state.sidecar_child, &state.ollama_child] {
        if let Ok(mut guard) = slot.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
    }
}
