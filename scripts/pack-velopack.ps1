<#
.SYNOPSIS
  Packages Visiglot for Windows using Velopack (vpk 1.2.161), generating Setup.exe,
  Portable.zip, full/delta .nupkg packages, releases.win.json, and RELEASES.
#>
param(
  [string]$Version = '',
  [string]$ExePath = '',
  [string]$StageDir = 'publish-win',
  [string]$OutputDir = 'Releases',
  [string]$GitHubRepo = 'Azornes/visiglot',
  [string]$GitHubToken = '',
  [switch]$Prerelease,
  [switch]$SkipDownloadPrev
)

$ErrorActionPreference = 'Stop'

if (-not $Version) {
  $conf = Get-Content -Raw 'src-tauri/tauri.conf.json' | ConvertFrom-Json
  $Version = $conf.version
}
if (-not $Version) {
  throw 'Unable to determine Visiglot version from src-tauri/tauri.conf.json.'
}

if (-not $ExePath) {
  $candidates = @(
    'target/release/visiglot.exe',
    'src-tauri/target/release/visiglot.exe'
  )
  foreach ($cand in $candidates) {
    if (Test-Path $cand) {
      $ExePath = $cand
      break
    }
  }
}
if (-not $ExePath -or -not (Test-Path $ExePath)) {
  throw "visiglot.exe not found (checked target/release and src-tauri/target/release)."
}

if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

Copy-Item -Force $ExePath (Join-Path $StageDir 'visiglot.exe')
if (Test-Path 'catalog.json') {
  Copy-Item -Force 'catalog.json' (Join-Path $StageDir 'catalog.json')
}

$vpkCmd = Get-Command vpk -ErrorAction SilentlyContinue
if (-not $vpkCmd) {
  throw "Velopack CLI 'vpk' is not installed. Run: dotnet tool install -g vpk --version 1.2.161"
}

if (-not $SkipDownloadPrev) {
  $dlArgs = @('download', 'github', '--repoUrl', "https://github.com/$GitHubRepo", '-o', $OutputDir)
  if ($GitHubToken) {
    $dlArgs += @('--token', $GitHubToken)
  }
  if ($Prerelease) {
    $dlArgs += '--pre'
  }
  Write-Host "Downloading previous release for delta generation..."
  & vpk @dlArgs
  if ($LASTEXITCODE -ne 0) {
    Write-Warning "No previous Velopack release found (exit $LASTEXITCODE); packing full package only."
  }
}

$packArgs = @(
  'pack',
  '-u', 'Visiglot',
  '-v', $Version,
  '-p', $StageDir,
  '-e', 'visiglot.exe',
  '-o', $OutputDir,
  '--packTitle', 'Visiglot',
  '--packAuthors', 'Azornes',
  '-i', 'src-tauri/icons/icon.ico',
  '--splashProgressColor', '#d97757'
)
if (Test-Path 'src-tauri/assets/update-splash.png') {
  $packArgs += @('-s', 'src-tauri/assets/update-splash.png')
}

Write-Host "Packing Visiglot v$Version with Velopack..."
& vpk @packArgs
if ($LASTEXITCODE -ne 0) {
  throw "vpk pack failed with exit code $LASTEXITCODE."
}

Get-ChildItem $OutputDir | Select-Object Name, Length | Format-Table -AutoSize
