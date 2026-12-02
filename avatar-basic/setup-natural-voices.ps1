# Run in an administrator PowerShell after restoring/copying this application.
# Offline only. Does not change the Windows default voice.
$ErrorActionPreference = 'Stop'
$dll = Join-Path $PSScriptRoot 'vendor/natural-voice/x64/NaturalVoiceSAPIAdapter.dll'
$voices = Join-Path $PSScriptRoot 'vendor/voices'
if (-not (Test-Path -LiteralPath $dll) -or -not (Test-Path -LiteralPath $voices)) {
    throw 'Missing vendor runtime or local models. See NATURAL-VOICES.txt.'
}
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this setup script in an administrator PowerShell.'
}
$settings = 'HKCU:/Software/NaturalVoiceSAPIAdapter/Enumerator'
New-Item -Path $settings -Force | Out-Null
New-ItemProperty -Path $settings -Name NarratorVoicePath -Value $voices -PropertyType String -Force | Out-Null
New-ItemProperty -Path $settings -Name NoEdgeVoices -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $settings -Name NoAzureVoices -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $settings -Name NoNarratorVoices -Value 0 -PropertyType DWord -Force | Out-Null
$registration = Start-Process -FilePath "$env:WINDIR/System32/regsvr32.exe" -ArgumentList @('/s', ('"' + $dll + '"')) -WindowStyle Hidden -Wait -PassThru
if ($registration.ExitCode -ne 0) { throw "Registration failed: $($registration.ExitCode)" }
& "$env:WINDIR/System32/WindowsPowerShell/v1.0/powershell.exe" -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'speech.ps1')
Write-Output 'Offline natural voices registered. Restart the application server.'
