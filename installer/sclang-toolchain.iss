; StainlessC AVR8 toolchain installer (Inno Setup 6+).
; Build with installer\build-installer.ps1 or:
;   iscc /DStageDir=<stage> /DOutputDir=<dist> installer\sclang-toolchain.iss

#define MyAppName "StainlessC Toolchain"
#define MyAppVersion "0.9.5"
#define MyAppGccVersion "16.2.0"
#define MyAppPublisher "JobsonAndrew"
#define MyAppURL "https://github.com/JobsonAndrew/StainlessC"
#define MyAppExeName "avr-gcc.exe"

#ifndef StageDir
  #define StageDir "stage"
#endif
#ifndef OutputDir
  #define OutputDir "dist"
#endif

[Setup]
AppId={{DFC6067B-F2C0-4923-9D44-0A8F872525B9}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion} (на базе GCC {#MyAppGccVersion})
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}
VersionInfoVersion=0.9.5.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} Setup
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoTextVersion={#MyAppVersion}
DefaultDirName=C:\sclang-toolchain
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
LicenseFile={#StageDir}\licenses\GPL-3.0.txt
OutputDir={#OutputDir}
OutputBaseFilename=StainlessC-Toolchain-{#MyAppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
ChangesEnvironment=yes
DisableProgramGroupPage=no
UninstallDisplayName={#MyAppName}
UninstallDisplayIcon={app}\bin\{#MyAppExeName}

[Languages]
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "addtopath"; Description: "Добавить каталог bin тулчейна в системный PATH"; GroupDescription: "Дополнительные задачи:"; Flags: checkedonce
Name: "installvsix"; Description: "Установить расширение StainlessC для VS Code"; GroupDescription: "Дополнительные задачи:"; Flags: checkedonce

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\StainlessC Toolchain README"; Filename: "{app}\README.txt"
Name: "{group}\StainlessC Examples"; Filename: "{app}\examples"
Name: "{group}\StainlessC Command Prompt"; Filename: "{cmd}"; Parameters: "/k ""{app}\sclang-env.cmd"""; WorkingDir: "{app}"; IconFilename: "{app}\bin\avr-gcc.exe"
Name: "{group}\Uninstall StainlessC Toolchain"; Filename: "{uninstallexe}"

[Run]
Filename: "{app}\README.txt"; Description: "Открыть README тулчейна"; Flags: shellexec nowait postinstall skipifsilent unchecked

[Code]
const
  EnvKey = 'SYSTEM\CurrentControlSet\Control\Session Manager\Environment';
  MarkerKey = 'Software\SClang\Toolchain';
  MarkerValue = 'PathAdded';

function NormalizeDir(S: string): string;
begin
  Result := S;
  while (Length(Result) > 0) and (Result[Length(Result)] = '\') do
    Delete(Result, Length(Result), 1);
end;

function PathContains(Path, Dir: string): Boolean;
begin
  Result := Pos(';' + Lowercase(NormalizeDir(Dir)) + ';',
                 ';' + Lowercase(Path) + ';') > 0;
end;

procedure AddToPath();
var
  Path: string;
  Dir: string;
begin
  Dir := NormalizeDir(ExpandConstant('{app}\bin'));
  if not RegQueryStringValue(HKLM, EnvKey, 'Path', Path) then
    Path := '';
  if PathContains(Path, Dir) then
    Exit;
  if Path <> '' then
    Path := Dir + ';' + Path
  else
    Path := Dir;
  RegWriteExpandStringValue(HKLM, EnvKey, 'Path', Path);
  RegWriteDWordValue(HKLM, MarkerKey, MarkerValue, 1);
end;

procedure RemoveFromPath();
var
  Path, Dir, Item, NewPath: string;
  I: Integer;
begin
  if not RegQueryStringValue(HKLM, EnvKey, 'Path', Path) then
    Exit;
  Dir := Lowercase(NormalizeDir(ExpandConstant('{app}\bin')));
  NewPath := '';
  while Path <> '' do
  begin
    I := Pos(';', Path);
    if I = 0 then
    begin
      Item := Path;
      Path := '';
    end
    else
    begin
      Item := Copy(Path, 1, I - 1);
      Delete(Path, 1, I);
    end;
    if (Item <> '') and (Lowercase(NormalizeDir(Item)) <> Dir) then
    begin
      if NewPath <> '' then
        NewPath := NewPath + ';';
      NewPath := NewPath + Item;
    end;
  end;
  RegWriteExpandStringValue(HKLM, EnvKey, 'Path', NewPath);
end;

function FindCodeCli(): string;
var
  Candidate, Path, Dir: string;
  I: Integer;
begin
  Result := '';

  Candidate := ExpandConstant('{localappdata}\Programs\Microsoft VS Code\bin\code.cmd');
  if FileExists(Candidate) then
  begin
    Result := Candidate;
    Exit;
  end;

  Candidate := ExpandConstant('{pf}\Microsoft VS Code\bin\code.cmd');
  if FileExists(Candidate) then
  begin
    Result := Candidate;
    Exit;
  end;

  Candidate := ExpandConstant('{pf32}\Microsoft VS Code\bin\code.cmd');
  if FileExists(Candidate) then
  begin
    Result := Candidate;
    Exit;
  end;

  Candidate := ExpandConstant('{localappdata}\Programs\Microsoft VS Code Insiders\bin\code-insiders.cmd');
  if FileExists(Candidate) then
  begin
    Result := Candidate;
    Exit;
  end;

  Candidate := ExpandConstant('{pf}\Microsoft VS Code Insiders\bin\code-insiders.cmd');
  if FileExists(Candidate) then
  begin
    Result := Candidate;
    Exit;
  end;

  Candidate := ExpandConstant('{pf32}\Microsoft VS Code Insiders\bin\code-insiders.cmd');
  if FileExists(Candidate) then
  begin
    Result := Candidate;
    Exit;
  end;

  Path := GetEnv('PATH');
  while Path <> '' do
  begin
    I := Pos(';', Path);
    if I = 0 then
    begin
      Dir := Path;
      Path := '';
    end
    else
    begin
      Dir := Copy(Path, 1, I - 1);
      Delete(Path, 1, I);
    end;
    if Dir <> '' then
    begin
      Candidate := NormalizeDir(Dir) + '\code.cmd';
      if FileExists(Candidate) then
      begin
        Result := Candidate;
        Exit;
      end;
      Candidate := NormalizeDir(Dir) + '\code-insiders.cmd';
      if FileExists(Candidate) then
      begin
        Result := Candidate;
        Exit;
      end;
    end;
  end;
end;

procedure InstallVsCodeExtension();
var
  CodeCli, VsixPath, Params: string;
  ResultCode: Integer;
begin
  VsixPath := ExpandConstant('{app}\extension\StainlessC.vsix');
  if not FileExists(VsixPath) then
  begin
    Log('StainlessC VSIX not found: ' + VsixPath);
    Exit;
  end;

  CodeCli := FindCodeCli();
  if CodeCli = '' then
  begin
    Log('VS Code CLI not found; extension was not installed.');
    SuppressibleMsgBox(
      'VS Code не найден. Расширение StainlessC не установлено.' + #13#10 +
      'Установите его вручную из файла: ' + VsixPath,
      mbInformation, MB_OK, IDOK);
    Exit;
  end;

  Params := '/C ""' + CodeCli + '" --install-extension "' + VsixPath + '" --force"';
  Log('Installing VS Code extension via: ' + CodeCli);
  if ExecAsOriginalUser(ExpandConstant('{cmd}'), Params, ExpandConstant('{app}'),
      SW_HIDE, ewWaitUntilTerminated, ResultCode) then
  begin
    if ResultCode = 0 then
    begin
      Log('VS Code extension installed successfully.');
      SuppressibleMsgBox(
        'Расширение StainlessC установлено в VS Code.' + #13#10 +
        'Перезапустите VS Code, чтобы оно активировалось.',
        mbInformation, MB_OK, IDOK);
    end
    else
    begin
      Log('code --install-extension failed with exit code ' + IntToStr(ResultCode));
      SuppressibleMsgBox(
        'Не удалось установить расширение StainlessC (код ' + IntToStr(ResultCode) + ').' + #13#10 +
        'Установите его вручную из файла: ' + VsixPath,
        mbError, MB_OK, IDOK);
    end;
  end
  else
  begin
    Log('Failed to start cmd.exe for VS Code extension installation.');
    SuppressibleMsgBox(
      'Не удалось запустить установку расширения VS Code.' + #13#10 +
      'Установите его вручную из файла: ' + VsixPath,
      mbError, MB_OK, IDOK);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    if WizardIsTaskSelected('addtopath') then
      AddToPath();
    if WizardIsTaskSelected('installvsix') then
      InstallVsCodeExtension();
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Added: DWord;
begin
  if CurUninstallStep = usUninstall then
  begin
    if RegQueryDWordValue(HKLM, MarkerKey, MarkerValue, Added) and (Added <> 0) then
    begin
      RemoveFromPath();
      RegDeleteValue(HKLM, MarkerKey, MarkerValue);
      RegDeleteKeyIfEmpty(HKLM, MarkerKey);
    end;
  end;
end;
