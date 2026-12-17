param(
    [switch]$Dev,
    [switch]$NoApp
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$SidecarDir = Join-Path $RepoRoot "sidecar"
$VenvPython = Join-Path $SidecarDir ".venv\Scripts\python.exe"
$PidFile = Join-Path $SidecarDir ".sidecar.pid"
$ReleaseExe = Join-Path $RepoRoot "src-tauri\target\release\kavalan.exe"

Write-Host "=== Kavalan One-Click Launcher ===" -ForegroundColor Cyan

# 1. Check Ollama & qwen3:8b-8k
try {
    $tags = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 3
    $hasModel = $tags.models | Where-Object { $_.name -like "qwen3:8b-8k*" }
    if ($hasModel) {
        Write-Host "[OK] Ollama is running and qwen3:8b-8k is available." -ForegroundColor Green
    } else {
        Write-Warning "Ollama is running, but 'qwen3:8b-8k' was not found. Run: ollama pull qwen3:8b-8k (continuing in RULE fallback mode)."
    }
} catch {
    Write-Warning "Ollama is not reachable at http://127.0.0.1:11434. Continuing in deterministic RULE fallback mode."
}

# 2. Ensure KAVALAN_SIDECAR_TOKEN
if (-not $env:KAVALAN_SIDECAR_TOKEN) {
    $bytes = New-Object byte[] 16
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $env:KAVALAN_SIDECAR_TOKEN = ($bytes | ForEach-Object { $_.ToString("x2") }) -join ""
}
Write-Host "[OK] KAVALAN_SIDECAR_TOKEN configured." -ForegroundColor Green

# 3. Start Python sidecar
if (-not (Test-Path $VenvPython)) {
    throw "Sidecar virtualenv not found at $VenvPython"
}

& (Join-Path $PSScriptRoot "stop_kavalan.ps1") | Out-Null

$sidecarProc = Start-Process `
    -FilePath $VenvPython `
    -ArgumentList "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", "8765" `
    -WorkingDirectory $SidecarDir `
    -PassThru `
    -WindowStyle Hidden

Set-Content -Path $PidFile -Value $sidecarProc.Id -Encoding ASCII

try {
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 500
        if ($sidecarProc.HasExited) {
            throw "Sidecar exited prematurely with code $($sidecarProc.ExitCode)"
        }
        try {
            $h = Invoke-RestMethod `
                -Uri "http://127.0.0.1:8765/health" `
                -Headers @{ "X-Kavalan-Token" = $env:KAVALAN_SIDECAR_TOKEN } `
                -TimeoutSec 2
            if ($h.status -eq "ok") {
                $ready = $true
                Write-Host "[OK] Sidecar healthy (contract=$($h.contract_version), playwright=$($h.playwright), template=$($h.template_loaded))." -ForegroundColor Green
                break
            }
        } catch {}
    }
    if (-not $ready) {
        throw "Sidecar did not pass /health within 20 seconds."
    }

    if ($NoApp) {
        Write-Host "Sidecar running (PID $($sidecarProc.Id)). Press Enter to stop..." -ForegroundColor Yellow
        Read-Host | Out-Null
        return
    }

    # 4. Launch Tauri desktop app (prefer built .exe unless -Dev is specified)
    if (-not $Dev -and (Test-Path $ReleaseExe)) {
        Write-Host "[OK] Launching standalone desktop app: $ReleaseExe" -ForegroundColor Cyan
        $appProc = Start-Process -FilePath $ReleaseExe -PassThru
        $appProc.WaitForExit()
    } else {
        Write-Host "[OK] Launching Tauri dev app (npm run tauri dev)..." -ForegroundColor Cyan
        Push-Location $RepoRoot
        try {
            npm run tauri dev
        } finally {
            Pop-Location
        }
    }
} finally {
    Write-Host "Stopping Kavalan sidecar..." -ForegroundColor Yellow
    & (Join-Path $PSScriptRoot "stop_kavalan.ps1")
}
