# Build the Android debug APK from the current branch and install it over the app
# on the emulator. Uses "install -r" so local app data is kept.
# Never uninstalls and never clears app data.
# Usage (from web-admin): npm run android:emu
$ErrorActionPreference = 'Stop'

$webAdmin   = Split-Path -Parent $PSScriptRoot
$androidDir = Join-Path $webAdmin 'android'
$adb        = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe'
$pkg        = 'com.titsmart.projectmanager'
$activity   = "$pkg/.MainActivity"
$apk        = Join-Path $androidDir 'app\build\outputs\apk\debug\app-debug.apk'

if (-not (Test-Path $adb)) { throw "adb not found: $adb" }

# Pick a connected emulator/device (prefer emulator-5554)
$devices = @(& $adb devices | Select-Object -Skip 1 | Where-Object { $_ -match '\tdevice$' } | ForEach-Object { ($_ -split '\t')[0] })
if ($devices.Count -eq 0) { throw 'No emulator/device connected. Start the emulator first.' }
$device = if ($devices -contains 'emulator-5554') { 'emulator-5554' } else { $devices[0] }
Write-Host "Device: $device"

# Test builds never offer in-app updates, so a GitHub release cannot overwrite them
$env:VITE_DISABLE_UPDATE_CHECK = 'true'

Set-Location $webAdmin
Write-Host '== 1/3 Build web bundle (mobile, production)'
npx vite build --config vite.config.mobile.ts --mode production
if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
npx cap sync android
if ($LASTEXITCODE -ne 0) { throw 'cap sync failed' }

Write-Host '== 2/3 Build debug APK'
Set-Location $androidDir
.\gradlew.bat assembleDebug --no-daemon
if ($LASTEXITCODE -ne 0) { throw 'Gradle build failed' }

Write-Host '== 3/3 Install over existing app (data kept) and launch'
$out = & $adb -s $device install -r $apk
Write-Host $out
if ("$out" -notmatch 'Success') { throw 'Install failed (app was not changed)' }
& $adb -s $device shell am start -n $activity | Out-Null

$head = (git -C $webAdmin rev-parse --short HEAD)
Write-Host "Done. Installed build from commit $head on $device."
