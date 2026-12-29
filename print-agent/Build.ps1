# Rebuild the desktop program using the .NET Framework compiler on x64 Windows.
# Keep exported third-party packages local, outside the application repository.
$ErrorActionPreference = 'Stop'
$target = Join-Path (Split-Path $PSScriptRoot) 'output\IliosPrint'
$drivers = Join-Path $target 'Drivers'
if (!(Test-Path "$drivers\tsc.inf") -or !(Test-Path "$drivers\si_prev.inf")) {
    throw 'Export the matching TSC and SATO driver packages with pnputil /export-driver into output\IliosPrint\Drivers first.'
}
foreach ($catalog in 'TSC.cat','si_prev64.cat') {
    if ((Get-AuthenticodeSignature -FilePath (Join-Path $drivers $catalog)).Status -ne 'Valid') { throw $catalog }
}
& "$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /r:System.Management.dll /r:System.Security.dll /r:System.Web.Extensions.dll "/out:$target\IliosPrint.exe" "$PSScriptRoot\Station.cs" "$PSScriptRoot\DotPrinter.cs" "$PSScriptRoot\TsplPrinter.cs"
if ($LASTEXITCODE) { throw 'Compilation failed' }
foreach ($file in 'Setup.cmd','Setup.ps1','Update.cmd','Update.ps1','Rollback.cmd','Rollback.ps1','README.md','Drivers.ps1') {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination $target
}
Compress-Archive -Path $target -DestinationPath "$target.zip" -Force
