[CmdletBinding()]
param([switch]$Offline)
$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
if (!$env:ANDROID_HOME) { $env:ANDROID_HOME='D:\AndroidSDK' }
if (!$env:JAVA_HOME) { $env:JAVA_HOME='D:\AndroidStudio\jbr' }
$tools=Join-Path $env:ANDROID_HOME 'build-tools\36.0.0'
$env:Path="$env:JAVA_HOME\bin;$env:Path"
$argsBuild=@(':app:assembleRelease','--console=plain')
if($Offline){$argsBuild+='--offline'}
& .\gradlew.bat @argsBuild
if ($LASTEXITCODE) {throw 'Android release build failed'}
$keys=Join-Path $env:LOCALAPPDATA 'XingjianSigning'
$out=Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Path $keys,$out -Force | Out-Null
$keyFile=Join-Path $keys 'release.p12'
$secret=Join-Path $keys 'release.dpapi'
$unsigned=Join-Path $PSScriptRoot 'app\build\outputs\apk\release\app-release-unsigned.apk'
$manifest = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $PSScriptRoot 'app\build\outputs\apk\release\output-metadata.json') | ConvertFrom-Json
$ver=[string]$manifest.elements[0].versionName
if($manifest.applicationId -ne 'cn.xingjian.local' -or $ver -notmatch '^\d+\.\d+\.\d+$'){throw 'Unexpected application or release version'}
$apk=Join-Path $out "Xingjian-$ver.apk"
try {
    if(!(Test-Path -LiteralPath $secret)){
        if(Test-Path -LiteralPath $keyFile){throw 'Existing signing identity needs its original DPAPI file'}
        $bytes=New-Object byte[] 36
        $random=[Security.Cryptography.RandomNumberGenerator]::Create()
        $random.GetBytes($bytes)
        $random.Dispose()
        ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $secret -Encoding Ascii
        [array]::Clear($bytes,0,$bytes.Length)
    }
    $pw=Get-Content -LiteralPath $secret | ConvertTo-SecureString
    $env:XJ_SIGNING=[System.Net.NetworkCredential]::new('local',$pw).Password
    if(!(Test-Path -LiteralPath $keyFile)){
        & "$env:JAVA_HOME\bin\keytool.exe" -genkeypair -alias xingjian -keystore $keyFile -storepass:env XJ_SIGNING -keypass:env XJ_SIGNING -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Xingjian Local' -storetype PKCS12
        if($LASTEXITCODE){throw 'Signing identity unavailable'}
    }
    & "$tools\apksigner.bat" sign --ks $keyFile --ks-key-alias xingjian --ks-pass env:XJ_SIGNING --out $apk $unsigned
    if($LASTEXITCODE){throw 'Signing failed'}
} finally {
    $env:XJ_SIGNING=$null
    if ($pw) { $pw.Dispose() }
}
& "$tools\apksigner.bat" verify --verbose --print-certs $apk
if($LASTEXITCODE){throw 'Signature verification failed'}
Get-FileHash -LiteralPath $apk -Algorithm SHA256
