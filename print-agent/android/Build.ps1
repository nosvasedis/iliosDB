$ErrorActionPreference='Stop'
$root=Split-Path (Split-Path $PSScriptRoot)
$out=Join-Path $root 'output\phone'
$tools=Join-Path $root 'output\android-tools'
$jdk=Join-Path $tools 'jdk\bin'
$bt=Join-Path $tools 'build'
$android=Join-Path $tools 'platform\android.jar'
function Invoke-AndroidTool {
    $cmdPath=$args[0]
    $toolArgs=$args[1..($args.Count-1)]
    & $cmdPath @toolArgs
    if($LASTEXITCODE -ne 0){throw "Failed: $cmdPath ($LASTEXITCODE)"}
}
foreach($name in 'sato','tsc','tsc-d4','tsc-d5','tsc-d6') { if(!(Test-Path "$out\assets\$name.bin")){throw 'Run python print-agent/android/assets.py first.'} }
$work=Join-Path $out ([guid]::NewGuid().ToString())
New-Item -ItemType Directory -Force "$work\classes" | Out-Null
Invoke-AndroidTool "$bt\aapt2.exe" compile --dir "$PSScriptRoot\res" -o "$work\res.zip"
Invoke-AndroidTool "$bt\aapt2.exe" link -I $android --manifest "$PSScriptRoot\AndroidManifest.xml" -A "$out\assets" -o "$work\base.apk" "$work\res.zip"
$src=Get-ChildItem "$PSScriptRoot\*.java" | Select-Object -ExpandProperty FullName
Invoke-AndroidTool "$jdk\javac.exe" -encoding UTF-8 -source 8 -target 8 -bootclasspath $android -classpath "$bt\core-lambda-stubs.jar" -d "$work\classes" @src
Invoke-AndroidTool "$jdk\jar.exe" cf "$work\code.jar" -C "$work\classes" .
Invoke-AndroidTool "$jdk\java.exe" -cp "$bt\lib\d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $android --output $work "$work\code.jar"
Invoke-AndroidTool "$jdk\jar.exe" uf "$work\base.apk" -C $work classes.dex
Invoke-AndroidTool "$bt\zipalign.exe" -f 4 "$work\base.apk" "$work\aligned.apk"
$keyDir=Join-Path $tools 'private'
New-Item -ItemType Directory -Force $keyDir | Out-Null
$ks=Join-Path $keyDir 'release.p12'
$pass=Join-Path $keyDir 'release.dpapi'
if(!(Test-Path $ks)) {
    $random=New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($random)
    $pw=[Convert]::ToBase64String($random)
    ConvertTo-SecureString $pw -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $pass
} else {
    $pw=[Net.NetworkCredential]::new('',(Get-Content $pass | ConvertTo-SecureString)).Password
}
try {
    $env:ILIOS_APK_PASS=$pw
    if(!(Test-Path $ks)){
        Invoke-AndroidTool "$jdk\keytool.exe" -genkeypair -keystore $ks -storetype PKCS12 '-storepass:env' ILIOS_APK_PASS -alias ilios -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Ilios Print Android'
    }
    $apk=Join-Path $root 'output\IliosPrint-Android.apk'
    Invoke-AndroidTool "$jdk\java.exe" -jar "$bt\lib\apksigner.jar" sign --ks $ks --ks-pass env:ILIOS_APK_PASS --out $apk "$work\aligned.apk"
    Invoke-AndroidTool "$jdk\java.exe" -jar "$bt\lib\apksigner.jar" verify --verbose --print-certs $apk
    Get-FileHash $apk | Format-List
} finally { $env:ILIOS_APK_PASS=$null }

