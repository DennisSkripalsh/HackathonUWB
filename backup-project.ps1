# Backup the HackathonUWB project as a timestamped zip at C:\development\
#
# Usage:
#   .\backup-project.ps1            # Lean backup: source + .git only (~50 MB, ~10 sec)
#   .\backup-project.ps1 -Full      # Everything including node_modules (~1.5 GB, ~3-5 min)

param(
    [switch]$Full
)

$ErrorActionPreference = 'Stop'

$source     = 'C:\development\Hackathon2026\HackathonUWB'
$destRoot   = 'C:\development'
$timestamp  = Get-Date -Format 'yyyy-MM-dd_HHmm'
$mode       = if ($Full) { 'full' } else { 'lean' }
$zipName    = "HackathonUWB-backup-$timestamp-$mode.zip"
$destZip    = Join-Path $destRoot $zipName

Write-Host ""
Write-Host "Backing up: $source" -ForegroundColor Cyan
Write-Host "       to:  $destZip" -ForegroundColor Cyan
Write-Host "     mode:  $mode" -ForegroundColor Cyan
Write-Host ""

# Stage to a temp folder using robocopy so we can exclude heavy/ephemeral dirs
$staging = Join-Path $env:TEMP "HackathonUWB-backup-stage-$timestamp"
if (Test-Path $staging) { Remove-Item -Recurse -Force $staging }
New-Item -ItemType Directory -Path $staging | Out-Null

$excludeDirs = @()
if (-not $Full) {
    $excludeDirs = @(
        'node_modules',
        'build',
        '.gradle',
        '.cxx',
        'DerivedData',
        'Pods'
    )
}

$robocopyArgs = @(
    $source,
    $staging,
    '/MIR',           # mirror
    '/NFL', '/NDL',   # no file/dir list spam
    '/NJH', '/NJS',   # no job header/summary
    '/MT:8',          # multithreaded
    '/R:1', '/W:1'    # don't retry forever on locked files
)
if ($excludeDirs.Count -gt 0) {
    $robocopyArgs += '/XD'
    $robocopyArgs += $excludeDirs
}

Write-Host "Staging files..." -ForegroundColor Yellow
& robocopy @robocopyArgs | Out-Null
# Robocopy uses non-zero exit codes for success (0-7 = OK, 8+ = error)
if ($LASTEXITCODE -ge 8) {
    Write-Host "Robocopy failed with exit code $LASTEXITCODE" -ForegroundColor Red
    exit 1
}

Write-Host "Compressing to zip..." -ForegroundColor Yellow
if (Test-Path $destZip) { Remove-Item -Force $destZip }
Compress-Archive -Path (Join-Path $staging '*') -DestinationPath $destZip -CompressionLevel Optimal

Write-Host "Cleaning staging folder..." -ForegroundColor Yellow
Remove-Item -Recurse -Force $staging

$size = (Get-Item $destZip).Length / 1MB
Write-Host ""
Write-Host "Backup complete." -ForegroundColor Green
Write-Host ("  File: {0}" -f $destZip)
Write-Host ("  Size: {0:N1} MB" -f $size)
Write-Host ""
