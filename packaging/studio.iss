#ifndef PayloadRoot
#define PayloadRoot "..\build\installer-payload"
#endif
#ifndef AppVersion
#define AppVersion "4.0.0-dev.2"
#endif
[Setup]
AppId={{C6BAC045-4507-4BFE-827E-733BD0DD8AE3}
AppName=natural-TTS SAPI
AppVersion={#AppVersion}
AppPublisher=natural-TTS SAPI
DefaultDirName={localappdata}\NaturalTTSSAPI
DefaultGroupName=natural-TTS SAPI
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=natural-TTS SAPI-{#AppVersion}-win-x64-Setup
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\natural-TTS SAPI.exe
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "{#PayloadRoot}\*"; DestDir: "{app}"; Excludes: "data\*"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#PayloadRoot}\data\*"; DestDir: "{app}\data"; Flags: onlyifdoesntexist uninsneveruninstall recursesubdirs createallsubdirs

[Icons]
Name: "{group}\natural-TTS SAPI"; Filename: "{app}\natural-TTS SAPI.exe"
Name: "{userdesktop}\natural-TTS SAPI"; Filename: "{app}\natural-TTS SAPI.exe"

[Run]
Filename: "{app}\natural-TTS SAPI.exe"; Description: "打开natural-TTS SAPI"; Flags: nowait postinstall skipifsilent runasoriginaluser

[Code]
function RunDeployment(Action: String): Boolean;
var Code: Integer;
begin
  Result := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + ExpandConstant('{app}\deployment.ps1') + '" -Action ' + Action,
    ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\deployment.ps1')) then
    if not RunDeployment('stop') then Result := 'Please close natural-TTS SAPI before continuing.';
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
    if not RunDeployment('install') then RaiseException('Offline voice setup failed. See the installation log and retry Setup.');
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
    if not RunDeployment('uninstall') then RaiseException('Unable to restore the previous voice adapter. Close TTS applications and retry.');
end;
