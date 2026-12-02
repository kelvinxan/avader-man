param([string]$RequestFile)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Speech
$speaker = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
    if (-not $RequestFile) {
        $voices = @($speaker.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object {
            @{ name = $_.VoiceInfo.Name; culture = $_.VoiceInfo.Culture.Name }
        })
        ConvertTo-Json -InputObject $voices -Compress
    } else {
        $request = Get-Content -LiteralPath $RequestFile -Raw -Encoding UTF8 | ConvertFrom-Json
        $speaker.SelectVoice($request.voice)
        $speaker.Rate = [int]$request.rate
        $speaker.SetOutputToWaveFile($request.output)
        $speaker.Speak([string]$request.text)
        $speaker.SetOutputToNull()
    }
} finally { $speaker.Dispose() }
