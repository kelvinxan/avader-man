param([ValidateSet('install','uninstall','stop')][string]$Action = 'install')
$ErrorActionPreference = 'Stop'
$appRoot = $PSScriptRoot
$dll = [IO.Path]::GetFullPath((Join-Path $appRoot 'vendor/natural-voice/x64/NaturalVoiceSAPIAdapter.dll'))
$settingsPath = 'HKCU:/Software/NaturalVoiceSAPIAdapter/Enumerator'
$clsidPath = 'Registry::HKEY_LOCAL_MACHINE\SOFTWARE\Classes\CLSID\{013ab33b-ad1a-401c-8bee-f6e2b046a94e}\InprocServer32'
$statePath = Join-Path $appRoot 'data/install-state.json'
$settingNames = @('NarratorVoicePath','NoEdgeVoices','NoAzureVoices','NoNarratorVoices')

function Stop-Studio {
    $pythonExe = [IO.Path]::GetFullPath((Join-Path $appRoot 'runtime/python.exe'))
    $launcherExe = [IO.Path]::GetFullPath((Join-Path $appRoot 'natural-TTS SAPI.exe'))
    $serverPath = [IO.Path]::GetFullPath((Join-Path $appRoot 'server.py'))
    foreach ($proc in Get-CimInstance Win32_Process -Filter "Name = 'python.exe' OR Name = 'natural-TTS SAPI.exe'") {
        if (($proc.ExecutablePath -eq $pythonExe -and $proc.CommandLine.Contains($serverPath)) -or $proc.ExecutablePath -eq $launcherExe) {
            Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
        }
    }
}
function Register-Dll([string]$path, [bool]$remove) {
    $arguments = @('/s')
    if ($remove) { $arguments += '/u' }
    $arguments += '"' + $path + '"'
    $p = Start-Process -FilePath "$env:WINDIR/System32/regsvr32.exe" -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Voice adapter registration failed: $($p.ExitCode)" }
}
if ($Action -eq 'stop') { Stop-Studio; exit 0 }
if ($Action -eq 'install') {
    New-Item -ItemType Directory -Path (Join-Path $appRoot 'data') -Force | Out-Null
    if (-not (Test-Path -LiteralPath $statePath)) {
        $previousDll = ''
        if (Test-Path -LiteralPath $clsidPath) { $previousDll = (Get-Item -LiteralPath $clsidPath).GetValue('') }
        $previousValues = @{}
        if (Test-Path -LiteralPath $settingsPath) {
            $key = Get-Item -LiteralPath $settingsPath
            foreach ($name in $settingNames) {
                if ($key.GetValueNames() -contains $name) { $previousValues[$name] = $key.GetValue($name) }
            }
        }
        @{ previousDll=$previousDll; values=$previousValues } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $statePath -Encoding UTF8
    }
    New-Item -Path $settingsPath -Force | Out-Null
    New-ItemProperty -Path $settingsPath -Name NarratorVoicePath -Value (Join-Path $appRoot 'vendor/voices') -PropertyType String -Force | Out-Null
    foreach ($name in @('NoEdgeVoices','NoAzureVoices')) { New-ItemProperty -Path $settingsPath -Name $name -Value 1 -PropertyType DWord -Force | Out-Null }
    New-ItemProperty -Path $settingsPath -Name NoNarratorVoices -Value 0 -PropertyType DWord -Force | Out-Null
    Register-Dll $dll $false
    & "$appRoot/runtime/python.exe" -c "import json,server; voices=json.loads(server.powershell()); assert len([v for v in voices if v['name'] in ['Microsoft Aria','Microsoft Jenny','Microsoft Guy','Microsoft Sonia','Microsoft Ryan']])==5"
    if ($LASTEXITCODE -ne 0) { throw 'The five English voices could not be loaded.' }
} else {
    Stop-Studio
    if (Test-Path -LiteralPath $statePath) {
        $state = Get-Content -LiteralPath $statePath -Raw -Encoding UTF8 | ConvertFrom-Json
        $current = if (Test-Path -LiteralPath $clsidPath) { (Get-Item -LiteralPath $clsidPath).GetValue('') } else { '' }
        if ($current -eq $dll) {
            Register-Dll $dll $true
            if ($state.previousDll -and (Test-Path -LiteralPath $state.previousDll)) { Register-Dll $state.previousDll $false }
            foreach ($name in $settingNames) {
                $property = $state.values.PSObject.Properties[$name]
                if ($null -ne $property) {
                    $kind = if ($name -eq 'NarratorVoicePath') { 'String' } else { 'DWord' }
                    New-ItemProperty -Path $settingsPath -Name $name -Value $property.Value -PropertyType $kind -Force | Out-Null
                } else { Remove-ItemProperty -Path $settingsPath -Name $name -ErrorAction SilentlyContinue }
            }
        }
    }
}
