<#
.SYNOPSIS
  Packages Visiglot for Windows using Velopack (vpk 1.2.161), generating Setup.exe,
  Portable.zip, full/delta .nupkg packages, releases.win.json, and RELEASES.
#>
param(
  [string]$Version = '',
  [string]$ExePath = '',
  [string]$LauncherExe = '',
  [string]$PluginsDir = '',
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

if (-not $LauncherExe) {
  $launcherCandidates = @(
    'target/release/visiglot-launcher.exe',
    'src-tauri/target/release/visiglot-launcher.exe'
  )
  foreach ($cand in $launcherCandidates) {
    if (Test-Path $cand) {
      $LauncherExe = $cand
      break
    }
  }
}
if (-not $LauncherExe -or -not (Test-Path $LauncherExe)) {
  throw "visiglot-launcher.exe not found (build with: cargo build --release -p visiglot-launcher)."
}
$resolvedLauncher = (Resolve-Path -LiteralPath $LauncherExe).Path
$signScript = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot 'vpk-sign.ps1')).Path

function Format-TemplateArg([string]$Value) {
  if ($Value -match '\s') { return "`"$Value`"" }
  return $Value
}
$signTemplate = "powershell -NoProfile -ExecutionPolicy Bypass -File $(Format-TemplateArg $signScript) $(Format-TemplateArg $resolvedLauncher) {{file}}"

if (Test-Path $StageDir) { Remove-Item -Recurse -Force $StageDir }
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

Copy-Item -Force $ExePath (Join-Path $StageDir 'visiglot.exe')
if (Test-Path 'catalog.json') {
  Copy-Item -Force 'catalog.json' (Join-Path $StageDir 'catalog.json')
}

if (-not $PluginsDir -and (Test-Path 'dist-plugins-windows')) {
  $PluginsDir = 'dist-plugins-windows'
}
if ($PluginsDir -and (Test-Path -LiteralPath $PluginsDir)) {
  $pluginFiles = @(Get-ChildItem -LiteralPath $PluginsDir -Filter '*.dll' -File | Where-Object {
    $_.Name -notmatch 'app_lib|visiglot'
  })
  if ($pluginFiles.Count -gt 0) {
    $stagePlugins = Join-Path $StageDir 'plugins'
    New-Item -ItemType Directory -Force -Path $stagePlugins | Out-Null
    foreach ($pf in $pluginFiles) {
      Copy-Item -LiteralPath $pf.FullName -Destination (Join-Path $stagePlugins $pf.Name) -Force
    }
    Write-Host "Staged $($pluginFiles.Count) native plugin DLL(s) into $stagePlugins."
  } else {
    Write-Warning "PluginsDir '$PluginsDir' contains no plugin DLLs."
  }
} else {
  Write-Warning "No Windows plugin directory supplied/found; packing without bundled plugins."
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
  '--splashProgressColor', '#d97757',
  '--signParallel', '1',
  '--signTemplate', $signTemplate
)
if (Test-Path 'src-tauri/assets/update-splash.png') {
  $packArgs += @('-s', 'src-tauri/assets/update-splash.png')
}

Write-Host "Packing Visiglot v$Version with Velopack..."
& vpk @packArgs
if ($LASTEXITCODE -ne 0) {
  throw "vpk pack failed with exit code $LASTEXITCODE."
}

$portableZip = Join-Path $OutputDir 'Visiglot-win-Portable.zip'
if (Test-Path -LiteralPath $portableZip) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $portableZip).Path)
  $tmp = [IO.Path]::GetTempFileName()
  try {
    $entry = $zip.Entries | Where-Object { $_.FullName -eq 'visiglot.exe' } | Select-Object -First 1
    if (-not $entry) {
      throw "$portableZip is missing root visiglot.exe."
    }
    [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $tmp, $true)
    $packedHash = (Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash
    $launcherHash = (Get-FileHash -LiteralPath $resolvedLauncher -Algorithm SHA256).Hash
    if ($packedHash -ne $launcherHash) {
      throw "$portableZip root visiglot.exe does not match visiglot-launcher.exe (Velopack stub would ship)."
    }
    Write-Host "Verified $portableZip root visiglot.exe matches visiglot-launcher.exe ($launcherHash)."
  } finally {
    $zip.Dispose()
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
  }
}

Get-ChildItem $OutputDir | Select-Object Name, Length | Format-Table -AutoSize
