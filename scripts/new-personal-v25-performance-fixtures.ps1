# SPDX-License-Identifier: GPL-3.0-or-later
# No existing directories are overwritten, no software is launched. Shared data
# for an external, identical-hardware visual comparison with RustyFiles.
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$OutputDirectory)
$ErrorActionPreference='Stop'
$root=[IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $root) { throw 'Refusing to overwrite existing dataset directory' }
$parent=Split-Path -Parent $root
if (!(Test-Path -LiteralPath $parent -PathType Container) -or ((Get-Item -LiteralPath $parent).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Expected existing ordinary directory parent' }
New-Item -ItemType Directory -Path $root | Out-Null
$utf8=[Text.UTF8Encoding]::new($false)
$manifest=[Collections.Generic.List[object]]::new()
foreach($count in @(100,1000,10000)) {
    foreach($side in @('A','B')) {
        $name='files-{0:D5}-{1}' -f $count,$side
        $folder=Join-Path $root $name
        New-Item -ItemType Directory -Path $folder | Out-Null
        [long]$bytes=0
        for($i=0;$i -lt $count;$i++) {
            $content=$utf8.GetBytes(('Synthetic {0:D5}' -f $i))
            $file=Join-Path $folder ('fixture-{0:D5}.txt' -f $i)
            [IO.File]::WriteAllBytes($file,$content)
            $bytes+=$content.Length
        }
        $manifest.Add([pscustomobject]@{ folder=$name; regularFiles=$count; bytes=$bytes })
    }
}
$manifest.ToArray() | ConvertTo-Json -Depth 3 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $root 'manifest.json')
Write-Output 'Created six identical-shape synthetic datasets. No real user files.'
