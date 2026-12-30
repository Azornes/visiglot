# Called by `vpk pack --signTemplate` once for every file Velopack would sign (--signParallel 1).
# Replaces Velopack's prebuilt execution stub (`*_ExecutionStub.exe`) with our source-built
# `visiglot-launcher.exe` to avoid antivirus false positives on patched unsigned stubs.
# Every other file is left untouched.
param(
    [Parameter(Mandatory = $true)][string]$Launcher,
    [Parameter(Mandatory = $true)][string]$File
)
$ErrorActionPreference = 'Stop'

if ((Split-Path $File -Leaf) -like '*_ExecutionStub.exe') {
    if (-not (Test-Path -LiteralPath $Launcher)) {
        throw "Launcher executable is missing: $Launcher (refusing to ship Velopack's prebuilt stub)."
    }
    Copy-Item -LiteralPath $Launcher -Destination $File -Force
    Write-Host "vpk-sign: replaced $(Split-Path $File -Leaf) with $(Split-Path $Launcher -Leaf)"
}
