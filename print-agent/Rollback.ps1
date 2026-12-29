# Restores the previous IliosPrint.exe backup on a USB station PC.
# By default restores IliosPrint.exe.orig.bak (the original pre-update binary); pass -Previous for the immediate prior backup.
param([switch]$Previous)
$ErrorActionPreference = 'Stop'

$folder = Join-Path $env:LOCALAPPDATA 'IliosPrint'
$exe = Join-Path $folder 'IliosPrint.exe'
$bak = Join-Path $folder 'IliosPrint.exe.bak'
$origBak = Join-Path $folder 'IliosPrint.exe.orig.bak'

$source = if (-not $Previous -and (Test-Path $origBak)) { $origBak } elseif (Test-Path $bak) { $bak } else { $null }
if (!$source) { throw "No backup found in $folder (expected IliosPrint.exe.orig.bak or IliosPrint.exe.bak)." }

Write-Host "Stopping IliosPrint.exe..."
Get-Process -Name IliosPrint -ErrorAction SilentlyContinue | ForEach-Object {
    Stop-Process -InputObject $_ -Force
    if (!$_.WaitForExit(10000)) { throw 'Could not stop IliosPrint.exe.' }
}

Write-Host "Restoring $source -> $exe..."
Copy-Item -LiteralPath $source -Destination $exe -Force

Write-Host "Starting restored IliosPrint.exe..."
Start-Process -FilePath $exe -WorkingDirectory $folder -WindowStyle Hidden
Start-Sleep -Seconds 2
$running = Get-Process -Name IliosPrint -ErrorAction SilentlyContinue
if (!$running) { throw "Restored IliosPrint.exe did not stay running. Check $folder\status.txt." }
Write-Host "OK: Rolled back and running (PID $($running[0].Id))."
