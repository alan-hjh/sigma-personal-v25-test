# SPDX-License-Identifier: GPL-3.0-or-later
# Create only synthetic files under a new, explicitly nominated test directory.
# This script does not open Sigma, change integration settings, or delete files.
[CmdletBinding()]
param(
    [string]$FixtureRoot = (Join-Path ([System.IO.Path]::GetTempPath()) ("SigmaV25-Test-" + [Guid]::NewGuid().ToString('N'))),
    [switch]$IncludeCancellationFile
)
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath($FixtureRoot)
if (Test-Path -LiteralPath $root) {
    throw "Refusing to overwrite an existing path: $root"
}
New-Item -ItemType Directory -Path $root | Out-Null
$project = Join-Path $root 'Projects'
$left = Join-Path $project 'Demo_Project'
$right = Join-Path $project 'Long_Project_Name_Experimental_Validation'
$target = Join-Path $root 'CopyTarget'
foreach ($d in @($project, $left, $right, $target, (Join-Path $left 'docs'), (Join-Path $left 'logs'))) {
    New-Item -ItemType Directory -Path $d | Out-Null
}
$utf8 = [System.Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllBytes((Join-Path $left 'Empty.txt'), [byte[]]@())
[IO.File]::WriteAllBytes((Join-Path $left 'ABC.txt'), $utf8.GetBytes('abc'))
[IO.File]::WriteAllBytes((Join-Path $left '中文目录试验-非常长的文件名-123456789.txt'), $utf8.GetBytes('message digest'))
[IO.File]::WriteAllBytes((Join-Path $left 'readme.md'), $utf8.GetBytes('sample only'))
[IO.File]::WriteAllBytes((Join-Path $left "apostrophe '& semicolon; name.txt"), $utf8.GetBytes('hello'))
[IO.File]::WriteAllBytes((Join-Path $right 'Another.txt'), $utf8.GetBytes('abc'))
if ($IncludeCancellationFile) {
    $big = [IO.File]::Create((Join-Path $left 'Cancellation-256MiB.bin'))
    try { $big.SetLength(268435456) } finally { $big.Dispose() }
}
$files = Get-ChildItem -LiteralPath $left -File | ForEach-Object {
    [pscustomobject]@{
        Name = $_.Name
        Bytes = $_.Length
        MD5 = (Get-FileHash -Algorithm MD5 -LiteralPath $_.FullName).Hash.ToLowerInvariant()
    }
}
$manifest = [pscustomobject]@{ Root=$root; Left=$left; Right=$right; CopyTarget=$target; Files=$files }
$manifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $root 'fixture-manifest.json') -Encoding UTF8
$manifest | ConvertTo-Json -Depth 5
