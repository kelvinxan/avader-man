#define AppVersion "2.0.0-test.1"
[Setup]
AppId={{C6BAC045-4507-4BFE-827E-733BD0DD8AE3}
AppName=声伴章节工作室
AppVersion={#AppVersion}
AppPublisher=Shengban Studio
DefaultDirName={localappdata}\ShengbanStudio
DefaultGroupName=声伴章节工作室
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=ShengbanStudio-2.0.0-test.1-win-x64-Setup
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\ShengbanStudio.exe
CloseApplications=yes
RestartApplications=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Files]
Source: "..\build\installer-payload\*"; DestDir: "{app}"; Excludes: "data\*"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\build\installer-payload\data\*"; DestDir: "{app}\data"; Flags: onlyifdoesntexist uninsneveruninstall recursesubdirs createallsubdirs

[Icons]
Name: "{group}\声伴章节工作室"; Filename: "{app}\ShengbanStudio.exe"
Name: "{userdesktop}\声伴章节工作室"; Filename: "{app}\ShengbanStudio.exe"

[Run]
Filename: "{app}\ShengbanStudio.exe"; Description: "打开声伴章节工作室"; Flags: nowait postinstall skipifsilent runasoriginaluser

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
    if not RunDeployment('stop') then Result := 'Please close Shengban Studio before continuing.';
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
