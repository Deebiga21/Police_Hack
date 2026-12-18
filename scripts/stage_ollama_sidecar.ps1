$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BinDir = Join-Path $RepoRoot "src-tauri\binaries"
$Dest = Join-Path $BinDir "ollama-x86_64-pc-windows-msvc.exe"

New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

$cmd = Get-Command ollama -ErrorAction SilentlyContinue
$src = if ($cmd) { $cmd.Source } elseif (Test-Path "Y:\Ollama\ollama.exe") { "Y:\Ollama\ollama.exe" } else { $null }

if (-not $src -or -not (Test-Path $src)) {
    throw "Could not locate ollama.exe on PATH or at Y:\Ollama\ollama.exe"
}

Copy-Item -Path $src -Destination $Dest -Force
$item = Get-Item $Dest
Write-Host "[OK] Staged Ollama externalBin: $($item.FullName) ($($item.Length) bytes)" -ForegroundColor Green
