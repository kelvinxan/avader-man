$ErrorActionPreference = 'Stop'
$url = 'http://127.0.0.1:18765'
$running = $false
try { $config = Invoke-RestMethod -Uri "$url/api/config" -TimeoutSec 2; $running = [bool]$config.audio_directory } catch {}
if (-not $running) {
    $pythonPath = (Get-Command python -ErrorAction Stop).Source
    Start-Process -FilePath $pythonPath -ArgumentList @('-u', 'server.py') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -RedirectStandardOutput "$PSScriptRoot/server.log" -RedirectStandardError "$PSScriptRoot/server-error.log"
    for ($attempt = 0; $attempt -lt 40; $attempt++) {
        Start-Sleep -Milliseconds 250
        try { $config = Invoke-RestMethod -Uri "$url/api/config" -TimeoutSec 1; $running = [bool]$config.audio_directory; if ($running) { break } } catch {}
    }
}
if (-not $running) { throw "Unable to start. Check server.log and server-error.log." }
Start-Process $url
