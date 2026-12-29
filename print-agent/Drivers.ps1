$ErrorActionPreference = 'Stop'
if (-not [Environment]::Is64BitProcess) { throw 'Windows x64 required.' }
$models = @(
    @{Name='SATO CX400'; Driver='si_prev.inf'; Cat='si_prev64.cat'; Usb='USB\VID_0557&PID_2006\*'},
    @{Name='TSC TTP-244'; Driver='tsc.inf'; Cat='TSC.cat'; Usb='USB\VID_1203&PID_0113\*'}
)
$monitor = 'HKLM:\SYSTEM\CurrentControlSet\Control\Print\Monitors\USB Monitor\Ports'
foreach ($model in $models) {
    $name = $model.Name
    if (-not (Get-PrinterDriver -Name $name -ErrorAction SilentlyContinue)) {
        $catalog = Join-Path "$PSScriptRoot\Drivers" $model.Cat
        if ((Get-AuthenticodeSignature -FilePath $catalog).Status -ne 'Valid') { throw "Invalid catalog: $name" }
        $inf = Join-Path "$PSScriptRoot\Drivers" $model.Driver
        pnputil.exe /add-driver $inf /install
        if ($LASTEXITCODE -notin 0,3010) { throw "Windows rejected $name" }
        Add-PrinterDriver -Name $name
    }
    $ids = @(Get-PnpDevice -PresentOnly | Where-Object InstanceId -Like $model.Usb | Select-Object -ExpandProperty InstanceId)
    $ports = @(Get-ChildItem $monitor | Where-Object {
        $_.PSChildName -match '^USB\d+$' -and $_.GetValue('Device Id') -in $ids
    })
    if ($ports.Count -ne 1) {
        Write-Warning "Connect $name and run Setup again to bind the USB port."
        continue
    }
    $port = $ports[0].PSChildName
    $queue = Get-Printer -Name $name -ErrorAction SilentlyContinue
    if (!$queue) {
        Add-Printer -Name $name -DriverName $name -PortName $port
    } elseif ($queue.DriverName -ne $name -or $queue.PortName -notmatch '^USB\d+$') {
        throw "Existing queue $name has a different driver or connection."
    } elseif ($queue.PortName -ne $port) {
        if (Get-PrintJob -PrinterName $name) { throw "Pending jobs on $name" }
        Set-Printer -Name $name -PortName $port
    }
}
