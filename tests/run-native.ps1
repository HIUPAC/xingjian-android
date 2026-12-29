# Offline by default. Explicit -ReadOnlySmoke only: fixed public fares, no credentials.
[CmdletBinding()]
param(
    [string]$Jdk = $env:JAVA_HOME,
    [string]$Sdk = $env:ANDROID_HOME,
    [string]$Studio = 'D:\AndroidStudio',
    [string]$GradleHome = $env:GRADLE_USER_HOME,
    [ValidateSet('jtr','kiwi','pilot','brek')][string[]]$ReadOnlySmoke = @()
)
$ErrorActionPreference = 'Stop'
if (!$Jdk) { $Jdk = Join-Path $Studio 'jbr' }
if (!$Sdk) { $Sdk = if ($env:ANDROID_SDK_ROOT) { $env:ANDROID_SDK_ROOT } else { 'D:\AndroidSDK' } }
if (!$GradleHome) { $GradleHome = Join-Path $env:USERPROFILE '.gradle' }
$java = Join-Path $Jdk 'bin\java.exe'
$javac = Join-Path $Jdk 'bin\javac.exe'
$android = Join-Path $Sdk 'platforms\android-36\android.jar'
$layout = Join-Path $Studio 'plugins\design-tools\lib\layoutlib.jar'
$cache = Join-Path $GradleHome 'caches\modules-2\files-2.1'
foreach ($needed in @($java, $javac, $android, $layout)) {
    if (!(Test-Path -LiteralPath $needed -PathType Leaf)) { throw "Missing local dependency: $needed" }
}

function Find-XingjianJar([string]$GroupName, [string]$Artifact, [string]$Version) {
    $directory = Join-Path $cache "$GroupName\$Artifact\$Version"
    $file = Get-ChildItem -LiteralPath $directory -File -Recurse -Filter "$Artifact-$Version.jar" -ErrorAction SilentlyContinue |
        Sort-Object FullName | Select-Object -First 1
    if (!$file) { throw "Missing cached $Artifact $Version in the Gradle cache. No downloads attempted." }
    return $file.FullName
}

$jars = @(
    Find-XingjianJar 'org.jsoup' 'jsoup' '1.21.2'
    Find-XingjianJar 'com.squareup.okhttp3' 'okhttp' '3.14.9'
    Find-XingjianJar 'com.squareup.okio' 'okio' '1.17.2'
)
$sources = Join-Path (Split-Path -Parent $PSScriptRoot) 'app\src\main\java\cn\xingjian\local'
$names = @('SecureMiMo', 'VoiceClip', 'AmapClient', 'GuideReader', 'AlertPlan', 'OfferQuery', 'WebFares', 'OpenInventory', 'BillTable', 'VisitAtlas', 'VisitEvidence', 'AlbumPdf', 'AlbumRules', 'FramePrint')
$assets=Join-Path (Split-Path -Parent $PSScriptRoot) 'app\src\main\assets'
$files = foreach ($name in $names) {
    Join-Path $sources "$name.java"
    Join-Path $PSScriptRoot "$($name)Test.java"
}
foreach($extra in 'TravelAction','McpWire','PhoneReturn','PlatformLinks','PublicTickets','OpenStay','ProductPage','BrekRates','FxReference','NativeGlass','RoomPicks','VoiceTurn'){
    $files += Join-Path $sources "$extra.java"
}
if($ReadOnlySmoke) { $files += Join-Path $PSScriptRoot 'PublicRatesSmoke.java' }
$temp = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath
$leaf = 'xingjian-native-' + [Guid]::NewGuid().ToString('N')
$output = Join-Path $temp $leaf
$null = New-Item -ItemType Directory -Path $output
try {
    # The JVM tests never construct widgets. Mirror only genuine drawable identifiers
    # so the same native button source compiles without an Android build directory.
    $glyphFolder=Join-Path (Split-Path -Parent $PSScriptRoot) 'app\src\main\res\drawable'
    $drawables = Get-ChildItem -LiteralPath $glyphFolder -File -Filter 'lucide_*.xml' | ForEach-Object { "static final int $($_.BaseName)=0;" }
    $resourceClass=Join-Path $output 'R.java'
    [IO.File]::WriteAllText($resourceClass, ('package cn.xingjian.local; final class R{static final class drawable{'+($drawables -join ' ')+'}}'))
    $files+=$resourceClass
    $compilePath = (@($android) + $jars) -join [IO.Path]::PathSeparator
    & $javac --release 17 -encoding UTF-8 -proc:none -cp $compilePath -d $output @files
    if ($LASTEXITCODE -ne 0) { throw 'JVM test compilation failed.' }
    # Android's SDK jar only contains stubs. Use layoutlib for real org.json operations.
    foreach ($name in $names) {
        $libraries = if ($name -eq 'SecureMiMo') { $android } else { @($layout) + $jars }
        $runtimePath = (@($output) + $libraries) -join [IO.Path]::PathSeparator
        & $java '-Dfile.encoding=UTF-8' '-Dstdout.encoding=UTF-8' "-Dxingjian.assets=$assets" -ea -cp $runtimePath "cn.xingjian.local.$($name)Test"
        if ($LASTEXITCODE -ne 0) { throw "$name offline test failed." }
    }
    if($ReadOnlySmoke) {
        & $java '-Dfile.encoding=UTF-8' '-Dstdout.encoding=UTF-8' -ea -cp $runtimePath 'cn.xingjian.local.PublicRatesSmoke' @ReadOnlySmoke
        if($LASTEXITCODE -ne 0) { throw 'Read-only public smoke did not pass.' }
    }
} finally {
    $created = (Resolve-Path -LiteralPath $output).ProviderPath
    if ($created -eq (Join-Path $temp $leaf) -and $leaf -match '^xingjian-native-[0-9a-f]{32}$') {
        Remove-Item -LiteralPath $created -Recurse -Force
    }
}
