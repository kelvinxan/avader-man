param(
    [ValidateRange(1024,65535)][int]$Port = 18765,
    [ValidateRange(0,2147483647)][int]$ServerPid = 0,
    [switch]$NoBrowser,
    [switch]$CheckOnly
)
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$url = "http://127.0.0.1:$Port"
$expectedAudio = [IO.Path]::Combine($taskRoot, 'data', 'audio')
$listeners = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
$owners = @($listeners | Select-Object -ExpandProperty OwningProcess -Unique)
if ($owners.Count -gt 1) { throw 'Multiple owners found; inspect the port manually.' }
if ($owners.Count -eq 0) {
    if ($ServerPid -ne 0) { throw 'No listener on this port. Refusing to stop an unrelated PID.' }
    Write-Host "No server listening on $Port."
} else {
    $ownerId = [int]$owners[0]
    if ($ServerPid -ne 0 -and $ServerPid -ne $ownerId) { throw 'Specified PID does not own this port.' }
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId"
    $config = Invoke-RestMethod -Uri "$url/api/config" -TimeoutSec 5
    if ([IO.Path]::GetFullPath($config.audio_directory) -ne $expectedAudio) {
        throw 'This port belongs to another project. Refusing to stop it.'
    }
    if ($info.CommandLine -notmatch '(?i)server\.py(?:"|\s|$)' -or $info.ExecutablePath -notmatch '(?i)python(?:w)?\.exe$') {
        throw 'The listener is not a recognized Python project server.'
    }
    Write-Host "Verified project server: PID $ownerId, version $($config.version), $expectedAudio"
    if (-not $CheckOnly) {
        $report = Invoke-RestMethod -Uri "$url/api/management" -TimeoutSec 5
        $active = @($report.jobs | Where-Object { $_.status -in @('queued','running','cancelling') })
        if ($active.Count -gt 0) { throw 'Speech jobs are active. Cancel or finish them before restarting; progress is retained.' }
        Stop-Process -Id $ownerId -ErrorAction Stop
        for ($attempt=0; $attempt -lt 40; $attempt++) {
            if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { break }
            Start-Sleep -Milliseconds 100
        }
        if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw 'Port still in use; startup aborted.' }
    }
}
if ($CheckOnly) { Write-Host 'Check only: no processes stopped or started.'; exit 0 }
$pythonExe = (Get-Command python -ErrorAction Stop).Source
Start-Process -FilePath $pythonExe -ArgumentList @('-u', 'server.py', '--port', "$Port") -WorkingDirectory $taskRoot -WindowStyle Hidden -RedirectStandardOutput "$taskRoot/server.log" -RedirectStandardError "$taskRoot/server-error.log"
$ready = $false
for ($attempt=0; $attempt -lt 60; $attempt++) {
    Start-Sleep -Milliseconds 250
    try {
        $newConfig = Invoke-RestMethod -Uri "$url/api/config" -TimeoutSec 1
        if ([IO.Path]::GetFullPath($newConfig.audio_directory) -eq $expectedAudio) { $ready=$true; break }
    } catch {}
}
if (-not $ready) { throw 'Startup failed; inspect server.log and server-error.log.' }
Write-Host "Ready: $($newConfig.version) at $url"
if (-not $NoBrowser) { Start-Process $url }
