[CmdletBinding()]
param(
    [switch]$WhatIf,
    [switch]$Android
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"
$repo = $PSScriptRoot
$backendEnv = Join-Path $repo "backend\.env"

function Get-EnvValue([string]$path, [string]$name) {
    $line = Get-Content $path | Where-Object { $_ -match "^$name=" } | Select-Object -First 1
    if (!$line) { throw "$name is missing from $path" }
    return $line.Substring($name.Length + 1).Trim('"')
}

function Invoke-Step([string]$label, [scriptblock]$action) {
    if ($WhatIf) {
        Write-Host "[WHATIF] $label"
        return
    }
    Write-Host "`n== $label ==" -ForegroundColor Cyan
    & $action
}

$localUrl = Get-EnvValue $backendEnv "DATABASE_URL"
if ($localUrl -notmatch "127\.0\.0\.1|localhost") {
    throw "DATABASE_URL must point to the local Docker database."
}

Invoke-Step "Start local PostgreSQL and Redis" {
    docker compose -p intrasense-db up -d db redis
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose failed" }
}

Invoke-Step "Apply migrations to local database only" {
    Push-Location (Join-Path $repo "backend")
    try {
        $env:NEON_DIRECT_DATABASE_URL = $localUrl
        alembic upgrade head
        if ($LASTEXITCODE -ne 0) { throw "Alembic migration failed" }
    } finally {
        Pop-Location
    }
}

Invoke-Step "Start local FastAPI" {
    $command = "Set-Location '$repo\backend'; `$env:NEON_POOLED_DATABASE_URL='$localUrl'; `$env:NEON_DIRECT_DATABASE_URL='$localUrl'; `$env:DEMO_API_KEY='local-demo-key'; uvicorn app.main:app --host 127.0.0.1 --port 8000"
    Start-Process powershell.exe -ArgumentList "-NoExit", "-Command", $command
}

Invoke-Step "Start Celery worker with solo pool" {
    $command = "Set-Location '$repo\backend'; `$env:NEON_POOLED_DATABASE_URL='$localUrl'; `$env:NEON_DIRECT_DATABASE_URL='$localUrl'; celery -A app.core.tasks.celery_app worker --loglevel=info --pool=solo"
    Start-Process powershell.exe -ArgumentList "-NoExit", "-Command", $command
}

Invoke-Step "Start Vite frontend" {
    $command = "Set-Location '$repo\frontend'; `$env:VITE_API_BASE_URL='http://127.0.0.1:8000'; `$env:VITE_DEMO_API_KEY='local-demo-key'; npm run dev -- --host 0.0.0.0"
    Start-Process powershell.exe -ArgumentList "-NoExit", "-Command", $command
}

if ($Android) {
    Invoke-Step "Forward Android USB ports" {
        adb reverse tcp:5173 tcp:5173
        if ($LASTEXITCODE -ne 0) { throw "adb reverse 5173 failed" }
        adb reverse tcp:8000 tcp:8000
        if ($LASTEXITCODE -ne 0) { throw "adb reverse 8000 failed" }
    }
}

if (!$WhatIf) {
    Write-Host "`nLocal demo processes started." -ForegroundColor Green
    Write-Host "FastAPI: http://127.0.0.1:8000/docs"
    Write-Host "Frontend: http://127.0.0.1:5173"
    if ($Android) {
        Write-Host "Phone: http://localhost:5173/driver"
    }
}
