param([switch]$ExistingDrivers)
$ErrorActionPreference = 'Stop'
if (!$ExistingDrivers) {
    $proc = Start-Process -FilePath powershell.exe -ArgumentList "-NoProfile -File `"$PSScriptRoot\Drivers.ps1`"" -Verb RunAs -WindowStyle Hidden -Wait -PassThru
    if ($proc.ExitCode -ne 0) { throw "Driver installation failed. Check administrator rights and the driver signature." }
}
$folder = Join-Path $env:LOCALAPPDATA 'IliosPrint'
New-Item -Path $folder -ItemType Directory -Force | Out-Null
$exe = Join-Path $folder 'IliosPrint.exe'
$source = Join-Path $PSScriptRoot 'IliosPrint.exe'
if (!(Test-Path $exe) -or (Get-FileHash $source).Hash -ne (Get-FileHash $exe).Hash) {
    Get-Process -Name IliosPrint -ErrorAction SilentlyContinue | Where-Object Path -EQ $exe | ForEach-Object {
        Stop-Process -InputObject $_
        if (!$_.WaitForExit(10000)) { throw 'IliosPrint is still running.' }
    }
    Copy-Item -LiteralPath $source -Destination $exe -Force
}
$pair = Start-Process -FilePath $exe -ArgumentList /pair -WindowStyle Hidden -Wait -PassThru
if ($pair.ExitCode -ne 0) { throw 'Station key could not be created.' }
$startup = [Environment]::GetFolderPath('Startup')
$link = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $startup 'IliosPrint.lnk'))
$link.TargetPath = $exe
$link.WorkingDirectory = $folder
$link.Save()
Start-Process -FilePath $exe -WindowStyle Hidden
Write-Host 'IliosDB / Settings / Labels / Stations'
Get-Content "$folder\pair.txt"
