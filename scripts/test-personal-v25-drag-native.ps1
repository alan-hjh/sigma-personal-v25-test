# Standalone test-only copy of the patched drag crate, with its exact production code.
# No actual network share, terminal, external drag, user file, or registry operation.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$ProbeDirectory)
$ErrorActionPreference='Stop'
$project=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$patch=Join-Path $project 'src-tauri\patches\drag'
$probe=[IO.Path]::GetFullPath($ProbeDirectory)
if (Test-Path -LiteralPath $probe) { throw 'Refusing overwrite of independent drag test workspace' }
New-Item -ItemType Directory -Path $probe | Out-Null
Copy-Item -Path (Join-Path $patch '*') -Destination $probe -Recurse
$productionLock=Join-Path $project 'src-tauri\Cargo.lock'
$lockHash=(Get-FileHash -Algorithm SHA256 -LiteralPath $productionLock).Hash
Copy-Item -LiteralPath $productionLock -Destination $probe
$sourceRoot=Join-Path $patch 'src'
foreach ($file in Get-ChildItem -LiteralPath $sourceRoot -File -Recurse) {
    $relative=$file.FullName.Substring($patch.Length+1)
    $actual=Join-Path $probe $relative
    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $file.FullName).Hash -ne (Get-FileHash -Algorithm SHA256 -LiteralPath $actual).Hash) { throw 'Independent test source is not byte-identical to patched production source' }
}
$manifest=Join-Path $probe 'Cargo.toml'
$text=[IO.File]::ReadAllText($manifest)
$devBlocks='(?ms)^\[dev-dependencies\.(?:tao|tauri|winit|wry)\]\r?\n.*?(?=^\[|\z)'
if ([regex]::Matches($text,$devBlocks).Count -ne 4) { throw 'Unexpected drag manifest; review before running' }
# Only the test-only copy removes example dependencies not exercised by these tests.
[IO.File]::WriteAllText($manifest,[regex]::Replace($text,$devBlocks,''),[Text.UTF8Encoding]::new($false))
& cargo.exe test --offline --manifest-path $manifest --lib -- --list
if ($LASTEXITCODE -ne 0) { throw 'Native drag fixture dependency/cache or compilation failed' }
& cargo.exe test --offline --manifest-path $manifest --lib platform_impl::platform::tests -- --test-threads=1
if ($LASTEXITCODE -ne 0) { throw 'Native drag tests failed' }
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $productionLock).Hash -ne $lockHash) { throw 'Production lock unexpectedly changed' }
