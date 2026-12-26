# Personal V2.5: run only in an explicitly authorized, separate Windows x64 build environment.
# No SDK installation, global PATH changes, application registration, or update service changes.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$OutputDirectory,
    [string]$BuildCacheRoot = 'E:\SigmaBuildCache'
)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem) {
    throw 'A Windows x64 build host with the official MSVC Rust toolchain is required.'
}
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$out = [IO.Path]::GetFullPath($OutputDirectory)
$cacheRoot = [IO.Path]::GetFullPath($BuildCacheRoot).TrimEnd('\')
if ([IO.Path]::GetPathRoot($cacheRoot) -ne 'E:\') { throw 'This personal build cache must stay on E:.' }
$cachePrefix = $cacheRoot + '\'
if (-not $root.StartsWith($cachePrefix, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Extract the independent candidate beneath E:\SigmaBuildCache before compiling.'
}
if (-not $out.StartsWith('E:\', [StringComparison]::OrdinalIgnoreCase)) { throw 'The build output directory must be on E:.' }
function Select-CacheDirectory([string]$Current, [string]$Fallback) {
    if ($Current) {
        $candidate = [IO.Path]::GetFullPath($Current)
        if ($candidate.StartsWith($cachePrefix, [StringComparison]::OrdinalIgnoreCase)) { return $candidate }
    }
    return (Join-Path $cacheRoot $Fallback)
}
$env:CARGO_TARGET_DIR = Join-Path $root 'src-tauri\target'
$env:CARGO_HOME = Select-CacheDirectory $env:CARGO_HOME 'cargo'
$env:npm_config_cache = Select-CacheDirectory $env:npm_config_cache 'npm-cache'
$env:TEMP = Select-CacheDirectory $env:TEMP 'temp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
foreach ($directory in @($env:CARGO_HOME,$env:npm_config_cache,$env:TEMP)) {
    New-Item -ItemType Directory -Force -Path $directory | Out-Null
}
# Existing project-approved E: Rustup toolchain may be selected by the caller.
# Do not download/install a duplicate or mutate global toolchains/PATH here.
if (Test-Path -LiteralPath $out) {
    throw "Refusing to overwrite an existing output path: $out"
}
Push-Location $root
try {
    & node.exe --version
    if ($LASTEXITCODE -ne 0) { throw 'Node.js 24.16+ is required.' }
    & rustc.exe --version
    if ($LASTEXITCODE -ne 0) { throw 'Official Rust/MSVC toolchain >=1.92 is required.' }
    & npm.cmd ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
    & npm.cmd run ts
    if ($LASTEXITCODE -ne 0) { throw 'TypeScript check failed. Do not ship.' }
    & npm.cmd run lint:check
    if ($LASTEXITCODE -ne 0) { throw 'Lint checks failed. Do not ship.' }
    & npm.cmd run test:unit:run -- --maxWorkers=2
    if ($LASTEXITCODE -ne 0) { throw 'Frontend tests failed. Do not ship.' }
    & cargo.exe test --locked --manifest-path src-tauri/Cargo.toml --target x86_64-pc-windows-msvc --lib
    if ($LASTEXITCODE -ne 0) { throw 'Native Rust tests failed. Do not ship.' }
    & npm.cmd run tauri:build:portable -- --target x86_64-pc-windows-msvc --no-bundle
    if ($LASTEXITCODE -ne 0) { throw 'Portable Windows build failed.' }
    $binary = Join-Path $env:CARGO_TARGET_DIR 'x86_64-pc-windows-msvc\release\sigma-file-manager.exe'
    if (-not (Test-Path -LiteralPath $binary -PathType Leaf)) { throw "Expected executable was not produced: $binary" }
    New-Item -ItemType Directory -Path $out | Out-Null
    Copy-Item -LiteralPath $binary -Destination (Join-Path $out 'SigmaPersonalV25.exe')
    foreach ($name in @('LICENSE.md','README.personal.zh-CN.md','PRIVACY_POLICY.md')) {
        Copy-Item -LiteralPath (Join-Path $root $name) -Destination $out
    }
    Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $out 'SigmaPersonalV25.exe') | Format-List
    Get-Item -LiteralPath (Join-Path $out 'SigmaPersonalV25.exe') | Select-Object Name,Length
    Write-Output 'Build candidate produced. Native E2E, undo safety, and startup performance remain separate release gates.'
} finally {
    Pop-Location
}
