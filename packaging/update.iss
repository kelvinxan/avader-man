[Setup]
AppId={{C6BAC045-4507-4BFE-827E-733BD0DD8AE3}
AppName=natural-TTS SAPI Code Update
AppVersion={#AppVersion}
DefaultDirName={localappdata}\NaturalTTSSAPI
UsePreviousAppDir=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
Uninstallable=no
DisableProgramGroupPage=yes
CloseApplications=no
RestartApplications=no
OutputDir=..\dist
OutputBaseFilename=natural-TTS SAPI-{#AppVersion}-win-x64-Update
Compression=lzma2/fast
SolidCompression=yes
SetupLogging=yes

[Files]
Source: "update_preflight.py"; Flags: dontcopy
Source: "{#UpdateManifest}"; DestName: "update-manifest.json"; Flags: dontcopy
Source: "{#PayloadRoot}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var Code: Integer; ErrorText: AnsiString;
begin
  Result := '';
  Log('Update target: ' + ExpandConstant('{app}'));
  if not FileExists(ExpandConstant('{app}\runtime\python.exe')) then begin
    Result := 'Install the dev.8 full baseline first, or select its installation directory.';
    exit;
  end;
  ExtractTemporaryFile('update_preflight.py');
  ExtractTemporaryFile('update-manifest.json');
  if not Exec(ExpandConstant('{app}\runtime\python.exe'),
    '-I -S "' + ExpandConstant('{tmp}\update_preflight.py') + '" "' + ExpandConstant('{app}') + '" "' + ExpandConstant('{tmp}\update-manifest.json') + '" "' + ExpandConstant('{tmp}\update-error.txt') + '"',
    ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code) then
    Result := 'Unable to run the installed Python runtime.'
  else if Code <> 0 then begin
    if LoadStringFromFile(ExpandConstant('{tmp}\update-error.txt'), ErrorText) then Result := String(ErrorText)
    else Result := 'Update preflight failed. No application files were replaced.';
  end;
end;
