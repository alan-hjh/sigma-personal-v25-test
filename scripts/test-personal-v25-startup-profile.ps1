# Opt-in real Release profiling with an independent, synthetic-only portable copy.
# No real file or shell association registration, no remote debug port, no screenshots.
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$Binary,
    [Parameter(Mandatory=$true)][string]$OutputDirectory,
    [ValidateSet('100','1000','10000')][int]$FileCount=100,
    [ValidateRange(1,12)][int]$WarmRuns=5
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT') { throw 'BLOCKED: actual Windows Release required' }
$identity=[Security.Principal.WindowsIdentity]::GetCurrent()
$principal=[Security.Principal.WindowsPrincipal]::new($identity)
$groups=& "$env:SystemRoot\System32\whoami.exe" /groups /fo csv /nh
if ($LASTEXITCODE -ne 0) { throw 'BLOCKED: cannot verify integrity' }
$labels=@([regex]::Matches(($groups -join "`n"),'S-1-16-\d+') | ForEach-Object Value | Sort-Object -Unique)
if ($identity.IsSystem -or $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator) -or ![Environment]::UserInteractive -or $labels.Count -ne 1 -or $labels[0] -notin 'S-1-16-8192','S-1-16-8448') {
    throw 'BLOCKED: requires ordinary Medium interactive Windows; no security/UAC changes'
}
$source=(Resolve-Path -LiteralPath $Binary).Path
if ([IO.Path]::GetFileName($source) -ne 'SigmaPersonalV25.exe' -or ((Get-Item -LiteralPath $source).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Expected ordinary independent SigmaPersonalV25.exe Release' }
if (Get-Process -Name 'SigmaPersonalV25','sigma-file-manager' -ErrorAction SilentlyContinue) { throw 'BLOCKED: close existing same-name Sigma process first; this script never closes another process' }
$root=[IO.Path]::GetFullPath($OutputDirectory)
if (Test-Path -LiteralPath $root) { throw 'Refusing to reuse an existing startup benchmark directory' }
New-Item -ItemType Directory -Path $root | Out-Null
$copy=Join-Path $root 'portable'
$fixture=Join-Path $root 'synthetic startup folder'
New-Item -ItemType Directory -Path $copy,$fixture | Out-Null
$exe=Join-Path $copy 'SigmaPersonalV25.exe'
Copy-Item -LiteralPath $source -Destination $exe
$sourceHash=(Get-FileHash -Algorithm SHA256 -LiteralPath $source).Hash
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $exe).Hash -ne $sourceHash) { throw 'Benchmark executable copy hash mismatch' }
for($n=0;$n -lt $FileCount;$n++) { [IO.File]::WriteAllText((Join-Path $fixture ('fixture-{0:D5}.txt' -f $n)), "synthetic sample $n") }
for($n=0;$n -lt 10;$n++) { New-Item -ItemType Directory -Path (Join-Path $fixture ('fixture-dir-{0:D2}' -f $n)) | Out-Null }
$profile=Join-Path $copy 'sigma-personal-v2-5-data\caches\startup-profile.json'
$workspaceFile=Join-Path $copy 'sigma-personal-v2-5-data\user-data\user-workspaces.json'
function Assert-SyntheticWorkspace {
    # Read only the benchmark's own new portable session, never an existing user profile.
    if (!(Test-Path -LiteralPath $workspaceFile -PathType Leaf)) { throw 'Synthetic workspace was not persisted on normal close' }
    if ((Get-Item -LiteralPath $workspaceFile).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected workspace reparse point' }
    $state=Get-Content -LiteralPath $workspaceFile -Raw | ConvertFrom-Json
    $current=@($state.workspaces | Where-Object { $_.isCurrent -eq $true })
    if ($current.Count -ne 1) { throw 'Expected exactly one current synthetic workspace' }
    $w=$current[0]
    $groups=$w.tabGroups
    $groupIndex=[int]$w.currentTabGroupIndex
    if ($groupIndex -lt 0 -or $groupIndex -ge $groups.Count) { throw 'Invalid saved synthetic tab group' }
    $tabs=$groups[$groupIndex]
    $tabIndex=[int]$w.currentTabIndex
    if ($tabIndex -lt 0 -or $tabIndex -ge $tabs.Count) { throw 'Invalid saved synthetic tab' }
    $actual=[IO.Path]::GetFullPath([string]$tabs[$tabIndex].path)
    if (![string]::Equals($actual.TrimEnd('\'), $fixture.TrimEnd('\'), [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Synthetic session did not preserve the intended active folder; timing is not accepted'
    }
}

if ($null -eq ('PersonalStartupWindowProbe' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PersonalStartupWindowProbe {
    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool IsWindowVisible(IntPtr hWnd);
}
'@
}
$allowed=@('process-start','native-setup-start','native-frame-restored','native-window-show','native-fallback-show','native-window-already-visible','app-mounted','settings-ready','workspace-ready','route-ready','first-pane-content','first-pane-interactive','first-pane-error','home-ready','other-page-ready')
$results=[Collections.Generic.List[object]]::new()
for($i=0;$i -le $WarmRuns;$i++) {
    if ($i -gt 0) { Assert-SyntheticWorkspace }
    if (Test-Path -LiteralPath $profile) {
        $file=Get-Item -LiteralPath $profile
        if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Unexpected owned profile file type' }
        Remove-Item -LiteralPath $profile -Force # only the old numeric profile in our new copy
    }
    $sw=[Diagnostics.Stopwatch]::StartNew()
    # First sample opens a known synthetic directory. Later samples restore that
    # single persisted synthetic directory by exercising the same session entry.
    $argsList=@('--personal-startup-profile')
    if ($i -eq 0) { $argsList+=('"' + $fixture + '"') }
    $proc=Start-Process -FilePath $exe -WorkingDirectory $copy -ArgumentList $argsList -PassThru
    $visibleMs=$null; $contentObservedMs=$null; $phases=$null; $done=$false
    try {
        while($sw.Elapsed.TotalSeconds -lt 45) {
            $proc.Refresh()
            if ($proc.HasExited) { throw 'Startup process exited before content was available' }
            if ($null -eq $visibleMs -and $proc.MainWindowHandle -ne [IntPtr]::Zero -and [PersonalStartupWindowProbe]::IsWindowVisible($proc.MainWindowHandle)) {
                $visibleMs=[math]::Round($sw.Elapsed.TotalMilliseconds,1)
            }
            if (Test-Path -LiteralPath $profile -PathType Leaf) {
                try { $candidate=@(Get-Content -LiteralPath $profile -Raw | ConvertFrom-Json) } catch { Start-Sleep -Milliseconds 100; continue }
                if ($candidate.Count -gt 16) { throw 'Unexpected startup profile count' }
                $seen=[Collections.Generic.HashSet[string]]::new()
                $last=-1.0
                foreach($phase in $candidate) {
                    if ($phase.PSObject.Properties.Name -notcontains 'phase' -or $phase.PSObject.Properties.Name -notcontains 'elapsedMs') { throw 'Invalid profile schema' }
                    if (@($phase.PSObject.Properties).Count -ne 2 -or [string]$phase.phase -notin $allowed -or !$seen.Add([string]$phase.phase)) { throw 'Unexpected/nonunique profile phase' }
                    if ($phase.elapsedMs -isnot [int] -and $phase.elapsedMs -isnot [long] -and $phase.elapsedMs -isnot [double] -and $phase.elapsedMs -isnot [decimal] -and $phase.elapsedMs -isnot [uint64]) { throw 'Timing value is not numeric' }
                    $value=[double]$phase.elapsedMs
                    if ([double]::IsNaN($value) -or [double]::IsInfinity($value) -or $value -lt $last -or $value -gt 60000) { throw 'Invalid phase timing' }
                    $last=$value
                }
                if ($seen.Contains('first-pane-error')) { throw 'Actual synthetic directory reported first-pane-error' }
                if ($seen.Contains('native-window-already-visible')) { throw 'Window was already visible before coordinated reveal; startup geometry gate failed' }
                $hasShow=$seen.Contains('native-window-show') -or $seen.Contains('native-fallback-show')
                $required=@('process-start','native-setup-start','native-frame-restored','app-mounted','settings-ready','workspace-ready','route-ready','first-pane-content','first-pane-interactive')
                $missing=@($required | Where-Object { !$seen.Contains($_) })
                if ($missing.Count -eq 0 -and $hasShow -and $null -ne $visibleMs -and $proc.Responding) {
                    $contentObservedMs=[math]::Round($sw.Elapsed.TotalMilliseconds,1)
                    $phases=$candidate; $done=$true; break
                }
            }
            Start-Sleep -Milliseconds 100
        }
        if (!$done) { throw 'Startup measurement timed out waiting for visible window, actual first pane content and Responding' }
        $results.Add([pscustomobject]@{
            sample=$i; kind=if($i -eq 0){'fresh-portable-profile'}else{'subsequent-process-restored-synthetic-session'}
            externalWindowVisibleMs=$visibleMs; externalContentObservedAndRespondingMs=$contentObservedMs
            phases=$phases
        })
        # Wait until ordinary close completes; V25 must not silently remain alive.
        if (!$proc.CloseMainWindow() -or !$proc.WaitForExit(15000)) { throw 'Measured process did not exit normally after close' }
        Assert-SyntheticWorkspace
    }
    finally {
        # Only the exact new process launched above may be stopped after a failure.
        if (!$proc.HasExited) { $proc.Kill(); $proc.WaitForExit(10000) | Out-Null }
        $proc.Dispose()
    }
}
$warm=@($results | Where-Object sample -gt 0)
$sorted=@($warm.externalContentObservedAndRespondingMs | Sort-Object)
$median=if(($sorted.Count % 2)-eq 0){($sorted[$sorted.Count/2-1]+$sorted[$sorted.Count/2])/2}else{$sorted[[math]::Floor($sorted.Count/2)]}
$report=[ordered]@{
    executableSha256=$sourceHash
    syntheticRegularFiles=$FileCount; syntheticFolders=10
    samples=$results.ToArray()
    subsequentContentObservedMedianMs=[math]::Round($median,1)
    subsequentContentObservedP95Ms=[math]::Round($sorted[[math]::Max(0,[math]::Ceiling($sorted.Count*0.95)-1)],1)
    subsequentContentObservedMaxMs=[math]::Round($sorted[-1],1)
    subsequentProfileFirstInteractiveP50Ms=$null
    subsequentProfileFirstInteractiveP95Ms=$null
    note='One fresh portable profile and subsequent new processes, not reboot/OS-cache cold; profile marks and Responding are not a real pointer test. Timing relative to this specific hardware/session.'
}
$interactive=@($warm | ForEach-Object { (@($_.phases | Where-Object phase -eq 'first-pane-interactive'))[0].elapsedMs } | Sort-Object)
$interactiveMedian=if(($interactive.Count % 2)-eq 0){($interactive[$interactive.Count/2-1]+$interactive[$interactive.Count/2])/2}else{$interactive[[math]::Floor($interactive.Count/2)]}
$report.subsequentProfileFirstInteractiveP50Ms=[math]::Round($interactiveMedian,1)
$report.subsequentProfileFirstInteractiveP95Ms=[math]::Round($interactive[[math]::Max(0,[math]::Ceiling($interactive.Count*0.95)-1)],1)
$report | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 (Join-Path $root 'startup-results.json')
Write-Output ('Startup measurements complete: fresh profile + {0} subsequent processes. Content observed median {1} ms, max {2} ms. Actual mouse interaction validated separately.' -f $WarmRuns,$report.subsequentContentObservedMedianMs,$report.subsequentContentObservedMaxMs)
