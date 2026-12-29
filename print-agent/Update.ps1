# Safe, reversible in-place update of IliosPrint.exe on a paired USB station PC.
# Does NOT touch Windows drivers, USB ports, or station.bin pairing.
# Automatically rolls back if compilation or /check fails.
param([switch]$SkipCheck)
$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess) { throw 'Windows x64 required.' }

$csc = "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (!(Test-Path $csc)) { throw "C# compiler not found at $csc" }

$folder = Join-Path $env:LOCALAPPDATA 'IliosPrint'
New-Item -Path $folder -ItemType Directory -Force | Out-Null

$exe = Join-Path $folder 'IliosPrint.exe'
$staged = Join-Path $folder 'IliosPrint.new.exe'
$bak = Join-Path $folder 'IliosPrint.exe.bak'
$origBak = Join-Path $folder 'IliosPrint.exe.orig.bak'

Write-Host '[1/4] Compiling IliosPrint.exe (Station + DotPrinter + TsplPrinter)...'
& $csc /nologo /target:winexe /platform:x64 `
    /r:System.Management.dll /r:System.Security.dll /r:System.Web.Extensions.dll `
    "/out:$staged" `
    "$PSScriptRoot\Station.cs" "$PSScriptRoot\DotPrinter.cs" "$PSScriptRoot\TsplPrinter.cs"
if ($LASTEXITCODE -ne 0 -or !(Test-Path $staged)) {
    Remove-Item -LiteralPath $staged -Force -ErrorAction SilentlyContinue
    throw 'Compilation failed. Existing IliosPrint.exe was not modified.'
}

Write-Host '[2/4] Stopping running IliosPrint.exe and backing up current binary...'
Get-Process -Name IliosPrint -ErrorAction SilentlyContinue | ForEach-Object {
    Stop-Process -InputObject $_ -Force
    if (!$_.WaitForExit(10000)) { throw 'Could not stop existing IliosPrint.exe.' }
}

$hadPrevious = Test-Path $exe
if ($hadPrevious) {
    Copy-Item -LiteralPath $exe -Destination $bak -Force
    if (!(Test-Path $origBak)) {
        Copy-Item -LiteralPath $exe -Destination $origBak -Force
    }
}

Move-Item -LiteralPath $staged -Destination $exe -Force

if (-not $SkipCheck) {
    Write-Host '[3/4] Verifying station health (/check)...'
    $check = Start-Process -FilePath $exe -ArgumentList '/check' -WorkingDirectory $folder -WindowStyle Hidden -Wait -PassThru
    if ($check.ExitCode -ne 0) {
        $statusFile = Join-Path $folder 'status.txt'
        $reason = if (Test-Path $statusFile) { Get-Content $statusFile -Raw } else { 'unknown error' }
        Write-Warning "Verification failed ($reason). Rolling back to previous IliosPrint.exe..."
        if ($hadPrevious -and (Test-Path $bak)) {
            Copy-Item -LiteralPath $bak -Destination $exe -Force
            Start-Process -FilePath $exe -WorkingDirectory $folder -WindowStyle Hidden
        }
        throw "Update aborted and rolled back. Reason: $reason"
    }
} else {
    Write-Host '[3/4] Skipping /check as requested.'
}

Write-Host '[4/4] Starting updated IliosPrint.exe...'
Start-Process -FilePath $exe -WorkingDirectory $folder -WindowStyle Hidden
Start-Sleep -Seconds 2
$running = Get-Process -Name IliosPrint -ErrorAction SilentlyContinue
if (!$running) {
    throw "IliosPrint.exe did not stay running. Check $folder\status.txt or run Rollback.ps1."
}
Write-Host "OK: IliosPrint.exe updated and running (PID $($running[0].Id))."
if (Test-Path $origBak) { Write-Host "Backup saved at: $origBak (run Rollback.ps1 to revert anytime)." }
