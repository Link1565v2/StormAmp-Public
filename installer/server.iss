; The StormAmp server's installer (2026-11-13), built by installer\build.ps1 with Inno Setup 6: dist\StormAmpServerSetup.exe.
; - Everything it needs is inside (Python and its packages, FFmpeg, the tray app): nothing else to install.
; - For this Windows user, no admin: the server runs as them (Plex's sign-in on this PC is theirs too), and its
;   updates replace its own files, so the program folder must be one they can write in. One they can't is refused.
; - Two folders, both asked on every install and upgrade: the program's, and the data's (settings, people, caches,
;   logs). The data folder is written to data-folder.txt beside app.py, which the server and tray app read; it's never
;   inside the program folder, and uninstalling never touches it. A silent install takes it as /DATA="folder"
;   (an upgrade keeps the one it has).
; - The data folder it offers is the one this PC's StormAmp already uses, wherever it's installed (this install's
;   data-folder.txt, else the installed copy's, else an old %LOCALAPPDATA% one); only with none of those is it
;   %LOCALAPPDATA%\StormAmp Data. A program folder (app.py, or a git checkout) is turned down as a data folder.
; - StormAmp running: Setup offers to close it (StormAmp.exe --quit, which stops its server too), rather than
;   only asking the person to close it themselves. A silent install closes it without asking: that is what
;   unattended means, and there is nobody to ask.
; - A silent install never puts anything on screen: the server's own updater installs that way, and a message box
;   nobody can click would leave the server down. What it has to refuse is settled in InitializeSetup, which writes
;   the reason to the log (/LOG=) and ends with 1; the pages' messages are for a person, who is there to read them.
;   (2026-11-18: a silent install used to show the data folder's messages.)
; - Start with Windows (in the tray) is a choice; the tray app's own menu switch writes the same value.
; - Another program folder chosen for a StormAmp that's installed already is a move (30 Dec 2026): it's installed there,
;   the start-up entry and the Windows service follow it (StormAmpService.exe --moved-from; one admin question if there's
;   a service), and the old folder is left until it's removed in Settings > Move StormAmp, which only the moved server
;   offers. Not silently when there's a service: Windows' question needs somebody there.
; - Another data folder chosen (30 Dec 2026): it asks whether to move the data there. Setup only checks it and leaves
;   data-move-asked.json; the server copies it once it's up, as Settings > Move StormAmp does (moving.py). Silently:
;   /DATA="new folder" /MOVEDATA=1 (without /MOVEDATA, /DATA= is the folder to use, as it always was).
; - It shows up like any installed app: a Start menu entry (and the desktop, if asked) that opens StormAmp, and an
;   Apps & Features entry (StormAmp Server, StormAmp, this version, the server icon) with an uninstaller.
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef Stage
  #define Stage "stage"
#endif
; (a test build sets these, and AppTitle/OutputName below, so it never waits for, takes over or looks like the
;  StormAmp already on the PC)
#ifndef TrayMutex
  #define TrayMutex "Local\StormAmpTray"
#endif
#ifndef RunValue
  #define RunValue "StormAmp"
#endif
#ifndef AppGuid
  #define AppGuid "B7D04A6E-3C21-4F8B-9E5A-2D61C8F0A947"
#endif
#ifndef AppTitle
  #define AppTitle "StormAmp Server"
#endif
#ifndef OutputName
  #define OutputName "StormAmpServerSetup"
#endif
#ifndef ServiceName
  #define ServiceName "StormAmp"
#endif

[Setup]
AppId={{{#AppGuid}}
AppName={#AppTitle}
AppVersion={#AppVersion}
AppVerName={#AppTitle} {#AppVersion}
AppPublisher=StormAmp
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\StormAmp Server
DisableDirPage=no
UsePreviousAppDir=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=dist
OutputBaseFilename={#OutputName}
SetupIconFile=..\tools\tray\server.ico
UninstallDisplayIcon={app}\StormAmp.exe
UninstallDisplayName={#AppTitle}
AppMutex={#TrayMutex}
CloseApplications=yes
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: startup; Description: "Start StormAmp when you sign in to Windows (it sits in the tray)"
Name: startmenu; Description: "Put StormAmp Server in the Start menu"
Name: desktopicon; Description: "Put StormAmp Server on the desktop"; Flags: unchecked

[InstallDelete]
; (the program's files are replaced whole, so nothing an older version had is left behind; the data isn't here)
Type: filesandordirs; Name: "{app}\python"
Type: filesandordirs; Name: "{app}\ffmpeg"
Type: filesandordirs; Name: "{app}\apk"
Type: filesandordirs; Name: "{app}\pcapp"
Type: filesandordirs; Name: "{app}\__pycache__"
; (not in a development build: there these are the deploy's files, see [Files])
#ifndef DevKeep
Type: filesandordirs; Name: "{app}\static"
Type: filesandordirs; Name: "{app}\homeassistant"
Type: files; Name: "{app}\*.py"
#endif

[Files]
#ifdef DevKeep
; A development build (2026-11-18; installer\dev-release.ps1 and dev-install.ps1 build with /DDevKeep=1). On the PC
; StormAmp is built on, the server's own files - its .py, static\ and the rest of what git has - are put straight
; onto the server as they're committed (tools\deploy_local.ps1), so they are usually NEWER than the ones an
; installer carries: it took minutes to build, and may wait longer to be installed. Replacing them took the server
; back, once, quietly. So here each file has one writer: those files are the deploy's, and this installs one only
; where there is none (a first install); the parts a file copy can't bring - the tray app, Python, FFmpeg, the
; apps handed out, the version - are this installer's, replaced whole as ever. Nothing is compared, so there is
; nothing to get wrong about which is newer. A published installer (no DevKeep) replaces everything, as it must.
Source: "{#Stage}\*"; DestDir: "{app}"; Excludes: "\python\*,\ffmpeg\*,\apk\*,\pcapp\*,\tidal\*,\StormAmp.exe,\StormAmpService.exe,\VERSION,\installed-from.txt"; Flags: onlyifdoesntexist recursesubdirs createallsubdirs
Source: "{#Stage}\tidal\*"; DestDir: "{app}\tidal"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Stage}\python\*"; DestDir: "{app}\python"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Stage}\ffmpeg\*"; DestDir: "{app}\ffmpeg"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#Stage}\apk\*"; DestDir: "{app}\apk"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "{#Stage}\pcapp\*"; DestDir: "{app}\pcapp"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "{#Stage}\StormAmp.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\StormAmpService.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\VERSION"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\installed-from.txt"; DestDir: "{app}"; Flags: ignoreversion
#else
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif
; (--quit talks to the running StormAmp through its named event, so this copy closes it whatever folder it's in)
Source: "{#Stage}\StormAmp.exe"; Flags: dontcopy

[Icons]
; (StormAmp.exe starts the server and sits in the tray; started again, it opens the app in the browser)
Name: "{userprograms}\{#AppTitle}"; Filename: "{app}\StormAmp.exe"; Comment: "Open StormAmp (it runs the server in the tray)"; Tasks: startmenu
Name: "{userdesktop}\{#AppTitle}"; Filename: "{app}\StormAmp.exe"; Comment: "Open StormAmp (it runs the server in the tray)"; Tasks: desktopicon
Name: "{userprograms}\{#AppTitle} Service Mode"; Filename: "{app}\StormAmpService.exe"; Parameters: "--setup"; Comment: "Run StormAmp as a Windows service, or go back to the tray app"; Tasks: startmenu

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "{#RunValue}"; ValueData: """{app}\StormAmp.exe"""; Tasks: startup
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "{#RunValue}"; Flags: uninsdeletevalue dontcreatekey

[Run]
Filename: "{app}\StormAmp.exe"; Description: "Start StormAmp now"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\data-folder.txt"
Type: files; Name: "{app}\previous-files.sha256"
Type: files; Name: "{app}\moved-from.txt"
Type: files; Name: "{app}\data-move.json"
Type: files; Name: "{app}\data-move.json.prev"
Type: files; Name: "{app}\data-move-asked.json"
Type: files; Name: "{app}\data-move-files.json"
Type: files; Name: "{app}\data-move-files.json.prev"
Type: filesandordirs; Name: "{app}\__pycache__"

[Messages]
FinishedLabel=StormAmp is installed. It runs in the tray: right-click its icon to open it in your browser.%n%nWindows may ask whether StormAmp may use the network: allow it on private networks, so phones and TVs at home can reach it.

[Code]
var
  DataPage: TInputDirWizardPage;
  ModePage: TInputOptionWizardPage;
  OldData: String;
  ServiceStopped: Boolean;
  OldApp: String;
  MoveDataTo: String;       // the data is to be moved here from OldData ('': it isn't)
  DataShown, DataText: String;

// Is StormAmp's Windows service set up? (Read from the registry: needs no admin.)
function ServiceExists: Boolean;
begin
  Result := RegKeyExists(HKLM, 'SYSTEM\CurrentControlSet\Services\{#ServiceName}');
end;

// Set up and in charge: on a real account, not the placeholder a half-finished setup leaves. (The tray runs otherwise.)
function ServiceHere: Boolean;
var
  Account: String;
begin
  Result := False;
  if not RegQueryStringValue(HKLM, 'SYSTEM\CurrentControlSet\Services\{#ServiceName}', 'ObjectName', Account) then Exit;
  Account := Lowercase(Trim(Account));
  Result := (Account <> '') and (Account <> 'localsystem') and (Pos('nt authority\', Account) <> 1) and (Pos('nt service\', Account) <> 1);
end;

function ServiceRunning: Boolean;
var
  Code: Integer;
begin
  // (sc query ... | find: findstr's exit code says whether it's RUNNING)
  Result := Exec(ExpandConstant('{cmd}'), '/C sc query {#ServiceName} | findstr /C:"RUNNING" >nul', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0);
end;

// Stops the service so its files can be replaced. Whoever set it up may do this without admin.
function StopService: Boolean;
var
  Code, I: Integer;
begin
  Result := not ServiceRunning;
  if Result then Exit;
  Exec(ExpandConstant('{sys}\sc.exe'), 'stop {#ServiceName}', '', SW_HIDE, ewWaitUntilTerminated, Code);
  for I := 1 to 120 do
  begin
    Sleep(500);
    if Exec(ExpandConstant('{cmd}'), '/C sc query {#ServiceName} | findstr /C:"STOPPED" >nul', '', SW_HIDE, ewWaitUntilTerminated, Code) and (Code = 0) then
    begin
      ServiceStopped := True;
      Result := True;
      Exit;
    end;
  end;
end;

function DataFile: String;
begin
  Result := ExpandConstant('{app}\data-folder.txt');
end;

function CurrentDataAt(App: String): String;
var
  Lines: TArrayOfString;
begin
  Result := '';
  if LoadStringsFromFile(AddBackslash(App) + 'data-folder.txt', Lines) and (GetArrayLength(Lines) > 0) then
    Result := RemoveQuotes(Trim(Lines[0]));
end;

// The data folder this PC's StormAmp uses now: this install's, else the copy Windows has installed, else an old
// one in %LOCALAPPDATA%. So a first install into a new folder still offers the data that's already here.
// Where Windows says this app is installed, if it is. (InitializeSetup can't ask {app}: it isn't set yet, and
// expanding it there is a runtime error on screen, even in a silent install. 2026-11-18.)
function InstalledAt: String;
begin
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + '{' + '{#AppGuid}' + '}_is1',
     'InstallLocation', Result) then Result := '';
  Result := RemoveBackslashUnlessRoot(Trim(Result));
end;

function DataInstalledHere: String;
var
  Loc: String;
begin
  Result := '';
  Loc := InstalledAt;
  if Loc <> '' then Result := CurrentDataAt(Loc);
  if Result <> '' then Exit;
  Loc := ExpandConstant('{localappdata}\StormAmp Data');
  if not FileExists(AddBackslash(Loc) + 'settings.json') then Loc := ExpandConstant('{localappdata}\StormAmp');
  if FileExists(AddBackslash(Loc) + 'settings.json') then Result := Loc;
end;

// (on a page: this install's folder first, then the rest)
function DataAlreadyHere: String;
begin
  Result := CurrentDataAt(WizardDirValue);
  if Result = '' then Result := DataInstalledHere;
end;

// A folder with the program in it (app.py, or a git checkout) and no settings.json of its own is not a data folder
function IsProgramFolder(Dir: String): Boolean;
begin
  Dir := AddBackslash(Dir);
  Result := (FileExists(Dir + 'app.py') or DirExists(Dir + '.git')) and not FileExists(Dir + 'settings.json');
end;

function CanWriteIn(Dir: String): Boolean;
var
  Probe: String;
begin
  Dir := RemoveBackslashUnlessRoot(Dir);
  while (Dir <> '') and not DirExists(Dir) do
  begin
    if ExtractFileDir(Dir) = Dir then Break;
    Dir := ExtractFileDir(Dir);
  end;
  Probe := AddBackslash(Dir) + 'stormamp-write-check.tmp';
  Result := DirExists(Dir) and SaveStringToFile(Probe, 'x', False);
  if Result then DeleteFile(Probe);
end;

// A is B, or inside it
function Within(A, B: String): Boolean;
begin
  A := Lowercase(AddBackslash(A));
  B := Lowercase(AddBackslash(B));
  Result := Copy(A, 1, Length(B)) = B;
end;

// Is there a folder there with anything in it?
function HasThings(Dir: String): Boolean;
var
  F: TFindRec;
begin
  Result := False;
  if not FindFirst(AddBackslash(Dir) + '*', F) then Exit;
  try
    repeat
      if (F.Name <> '.') and (F.Name <> '..') then Result := True;
    until Result or not FindNext(F);
  finally
    FindClose(F);
  end;
end;

// The program folder StormAmp is installed in now, if Dir is another one: installing there moves it. Else ''.
function MovingFrom(Dir: String): String;
begin
  Result := InstalledAt;
  if (Result = '') or (CompareText(Result, RemoveBackslashUnlessRoot(Trim(Dir))) = 0) or not FileExists(AddBackslash(Result) + 'app.py') then Result := '';
end;

// Does the Windows service run from this folder?
function ServiceRunsFrom(Dir: String): Boolean;
var
  Image: String;
begin
  Result := (Dir <> '') and RegQueryStringValue(HKLM, 'SYSTEM\CurrentControlSet\Services\{#ServiceName}', 'ImagePath', Image) and
    (Pos(Lowercase(AddBackslash(Dir)), Lowercase(RemoveQuotes(Trim(Image)))) = 1);
end;

// A silent install, settled with nothing on screen: the folders it was given, checked as the pages check them.
// It says why in the log (/LOG=) and ends with 1, because the updater installs this way with nobody watching.
function SilentlyRefused: String;
var
  Dir, D: String;
begin
  Result := '';
  Dir := RemoveBackslashUnlessRoot(Trim(ExpandConstant('{param:DIR|}')));
  if Dir = '' then Dir := InstalledAt;                  // (an upgrade keeps its folder: UsePreviousAppDir)
  if Dir = '' then Dir := ExpandConstant('{autopf}\{#AppTitle}');
  D := RemoveBackslashUnlessRoot(Trim(ExpandConstant('{param:DATA|}')));
  if D = '' then D := CurrentDataAt(Dir);
  if D = '' then D := DataInstalledHere;
  if D = '' then
    Result := 'Say where StormAmp keeps its data: /DATA="D:\StormAmp Data" (a silent install doesn''t choose one for you).'
  else if (Length(D) < 3) or (Copy(D, 2, 2) <> ':\') and (Copy(D, 1, 2) <> '\\') then
    Result := 'The data folder must be a full path, like D:\StormAmp Data (it was ' + D + ').'
  else if Within(D, Dir) or Within(Dir, D) then
    Result := 'The data folder (' + D + ') can''t be in the program folder (' + Dir + '), or hold it.'
  else if IsProgramFolder(D) then
    Result := D + ' is a program folder (it has app.py in it), not a data folder.'
  else if (MovingFrom(Dir) <> '') and (Within(Dir, MovingFrom(Dir)) or Within(MovingFrom(Dir), Dir)) then
    Result := 'StormAmp is in ' + MovingFrom(Dir) + ' now: the new program folder (' + Dir + ') can''t be inside it, or hold it.'
  else if ServiceRunsFrom(MovingFrom(Dir)) then
    Result := 'StormAmp runs as a Windows service from ' + MovingFrom(Dir) + ': run Setup with its window to move it (Windows asks for admin).'
  else if not CanWriteIn(Dir) then
    Result := 'This Windows user can''t write in ' + Dir + ', and StormAmp''s updates have to.'
  else if not CanWriteIn(D) then
    Result := 'This Windows user can''t write in ' + D + '.';
end;

// The StormAmp that's running (this Windows user's, or this test build's) asked to stop, and waited for
function CloseRunning: Boolean;
var
  Code, I: Integer;
begin
  Result := not CheckForMutexes('{#TrayMutex}');
  if Result then Exit;
  ExtractTemporaryFile('StormAmp.exe');
  if not Exec(ExpandConstant('{tmp}\StormAmp.exe'), '--quit', '', SW_HIDE, ewWaitUntilTerminated, Code) then Exit;
  for I := 1 to 40 do                               // (10 s more: it stops its server first)
  begin
    Result := not CheckForMutexes('{#TrayMutex}');
    if Result then Exit;
    Sleep(250);
  end;
end;

function InitializeSetup: Boolean;
var
  Why: String;
begin
  Result := True;
  if WizardSilent then
  begin
    Why := SilentlyRefused;
    if Why <> '' then
    begin
      Log('StormAmp: nothing was installed. ' + Why);
      Result := False;
      Exit;                                         // (refused stays refused: the running StormAmp is left alone)
    end;
    // (nobody to ask: a silent install closes StormAmp itself, which is what unattended means)
    if CheckForMutexes('{#TrayMutex}') then
    begin
      Result := CloseRunning;
      if Result then Log('StormAmp: closed the StormAmp that was running')
      else Log('StormAmp: nothing was installed. StormAmp Server is still open and wouldn''t close.');
    end;
    Exit;
  end;
  if not CheckForMutexes('{#TrayMutex}') then Exit;
  if SuppressibleMsgBox('StormAmp Server is still open. Setup can close it and carry on, or you can close it yourself from its icon in the system tray. Music playing from it stops.' + #13#10#13#10 +
     'Close StormAmp Server and carry on?', mbConfirmation, MB_YESNO, IDYES) = IDYES then
  begin
    if not CloseRunning then
      SuppressibleMsgBox('StormAmp Server didn''t close. Close it yourself: right-click its icon in the system tray and choose Quit StormAmp.', mbError, MB_OK, IDOK);
  end;
end;

procedure InitializeWizard;
begin
  DataPage := CreateInputDirPage(wpSelectDir, 'Where should StormAmp keep its data?',
    'Its settings, the people who use it, sign-ins, caches and logs.',
    'StormAmp keeps its data apart from the program, so updates replace the program and leave the data alone. ' +
    'Uninstalling leaves it too. The caches can grow to several GB (song covers, converted songs), so choose a drive with room.' + #13#10#13#10 +
    'Choose the folder, then click Next.', False, 'StormAmp Data');
  DataPage.Add('');
  DataText := DataPage.SubCaptionLabel.Caption;
  DataPage.Values[0] := ExpandConstant('{localappdata}\StormAmp Data');
  // (every install and upgrade: it opens on how this copy runs now, so running Setup again can also switch it)
  ModePage := CreateInputOptionPage(DataPage.ID, 'How should StormAmp run?',
    'You can change this later: StormAmp Server Service Mode in the Start menu, or run Setup again.',
    'Choose one, then click Next.', True, False);
  ModePage.Add('Tray App Only: the server runs while you''re signed in, with an icon in the system tray');
  ModePage.Add('Windows Service: starts with the PC and keeps running when you sign out, with the same tray icon while you''re signed in. Needs admin, and your ' +
    'Windows password typed into Windows'' own Services window. Plex must be running too for your library to play.');
  if ServiceHere then ModePage.SelectedValueIndex := 1 else ModePage.SelectedValueIndex := 0;
end;

procedure CurPageChanged(CurPageID: Integer);
var
  Cmd: String;
begin
  if (CurPageID = wpSelectDir) and (InstalledAt <> '') and FileExists(AddBackslash(InstalledAt) + 'app.py') then
    WizardForm.SelectDirBrowseLabel.Caption := 'StormAmp is in ' + InstalledAt + ' now. To keep it there, click Next. To move it, choose another folder.';
  if CurPageID = DataPage.ID then
  begin
    // (the folder StormAmp uses on this PC already, if there is one; coming back to the page keeps what was chosen)
    OldData := RemoveBackslashUnlessRoot(DataAlreadyHere);
    Cmd := ExpandConstant('{param:DATA|}');
    if Cmd = '' then Cmd := OldData;
    if (Cmd <> '') and (Cmd <> DataShown) then DataPage.Values[0] := Cmd;
    DataShown := Cmd;
    if (OldData <> '') and FileExists(AddBackslash(OldData) + 'settings.json') then
      DataPage.SubCaptionLabel.Caption := 'StormAmp''s data is in ' + OldData + ' now.' + #13#10#13#10 +
        'To keep it there, click Next. To move it, choose another folder: Setup asks before anything is moved.'
    else
      DataPage.SubCaptionLabel.Caption := DataText;
  end;
  if (CurPageID = wpFinished) and (MoveDataTo <> '') then
    WizardForm.FinishedLabel.Caption := 'StormAmp is installed. Once it''s running, it moves its data to ' + MoveDataTo + ' while you use it, then restarts once to finish.' + #13#10#13#10 +
      'See how it''s going in Settings > Move StormAmp. The old data folder is left as it is, and removed there when you say so.';
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  D: String;
begin
  Result := True;
  if WizardSilent then Exit;              // (no pages: InitializeSetup settled a silent install already)
  if CurPageID = wpSelectDir then
  begin
    if not CanWriteIn(WizardDirValue) then
    begin
      SuppressibleMsgBox('Your Windows user can''t write in that folder without admin (Program Files is like that), and StormAmp needs to: its updates replace its own files there.' + #13#10#13#10 +
        'Choose a folder of your own instead, for example in your user folder or on another drive.', mbError, MB_OK, IDOK);
      Result := False;
    end
    else if MovingFrom(WizardDirValue) <> '' then
    begin
      D := MovingFrom(WizardDirValue);
      if Within(WizardDirValue, D) or Within(D, WizardDirValue) then
      begin
        SuppressibleMsgBox('StormAmp is in ' + D + ' now. The new folder can''t be inside that one, or hold it.', mbError, MB_OK, IDOK);
        Result := False;
      end
      else
        Result := SuppressibleMsgBox('StormAmp is in ' + D + ' now. Setup will move it to ' + WizardDirValue + '.' + #13#10#13#10 +
          'The next page asks about its data. The old folder is left there: once StormAmp is running from the new one, remove it in Settings > Move StormAmp.' + #13#10#13#10 + 'Move StormAmp?',
          mbConfirmation, MB_YESNO, IDYES) = IDYES;
    end;
    Exit;
  end;
  if CurPageID <> DataPage.ID then Exit;
  MoveDataTo := '';
  D := RemoveBackslashUnlessRoot(Trim(DataPage.Values[0]));
  if (Length(D) < 3) or (Copy(D, 2, 2) <> ':\') and (Copy(D, 1, 2) <> '\\') then
  begin
    SuppressibleMsgBox('Give the data folder as a full path, like D:\StormAmp Data.', mbError, MB_OK, IDOK);
    Result := False;
  end
  else if Within(D, WizardDirValue) or Within(WizardDirValue, D) then
  begin
    SuppressibleMsgBox('The data folder can''t be in the program folder (or hold it): updates replace the program folder''s contents. Choose another folder.', mbError, MB_OK, IDOK);
    Result := False;
  end
  else if not CanWriteIn(D) then
  begin
    SuppressibleMsgBox('Your Windows user can''t write in that folder. Choose one it can.', mbError, MB_OK, IDOK);
    Result := False;
  end
  else if IsProgramFolder(D) then
  begin
    SuppressibleMsgBox('That folder holds StormAmp''s own program files (app.py), so it''s a program folder, not a data folder. StormAmp would start afresh there and write its settings, caches and logs in among them.' + #13#10#13#10 +
      'Choose a folder of its own, like ' + ExpandConstant('{localappdata}\StormAmp Data') + '.', mbError, MB_OK, IDOK);
    Result := False;
  end
  else if (OldData <> '') and (CompareText(D, RemoveBackslashUnlessRoot(OldData)) <> 0) and FileExists(AddBackslash(OldData) + 'settings.json') then
  begin
    if FileExists(AddBackslash(D) + 'settings.json') then
      Result := SuppressibleMsgBox('StormAmp''s data is in ' + OldData + ' now, and ' + D + ' has StormAmp data of its own.' + #13#10#13#10 +
        'Use what''s in ' + D + ' from now on? Nothing is moved, and anything changed since it was last used isn''t in it. (To go back to a folder you moved from, choose No, keep the folder in use, and use Move Back in Settings > Move StormAmp.)',
        mbConfirmation, MB_YESNO or MB_DEFBUTTON2, IDNO) = IDYES
    else if ExtractFileDir(D) = D then
    begin
      SuppressibleMsgBox('Choose a folder, not a whole drive: ' + AddBackslash(D) + 'StormAmp Data', mbError, MB_OK, IDOK);
      Result := False;
    end
    else if HasThings(D) and not FileExists(AddBackslash(D) + '.stormamp-moving.json') then     // (a half-made copy of ours may be finished)
    begin
      SuppressibleMsgBox(D + ' has other things in it. Choose an empty folder, or type a new name and StormAmp makes it.', mbError, MB_OK, IDOK);
      Result := False;
    end
    else if Within(D, OldData) or Within(OldData, D) then
    begin
      SuppressibleMsgBox('StormAmp''s data is in ' + OldData + ' now. The new folder can''t be inside that one, or hold it.', mbError, MB_OK, IDOK);
      Result := False;
    end
    else
      case SuppressibleMsgBox('StormAmp''s data is in ' + OldData + ' now. Move it to ' + D + '?' + #13#10#13#10 +
        'Yes: StormAmp moves it once it''s running, checks it, and goes back by itself if anything goes wrong. The old folder is left until you remove it.' + #13#10 +
        'No: start fresh in ' + D + ', with no settings, people or sign-ins. The data in ' + OldData + ' is left alone.' + #13#10 +
        'Cancel: choose again.', mbConfirmation, MB_YESNOCANCEL, IDCANCEL) of
        IDYES: MoveDataTo := D;
        IDNO: ;
      else
        Result := False;
      end;
  end;
  if Result then DataPage.Values[0] := D;
end;

// A silent install (no pages): the data folder from /DATA=, else the one this install has; never a guess
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  OldApp := MovingFrom(WizardDirValue);   // (asked now: installing writes the new folder where this looks)
  // (the updater has stopped it already; an install by hand stops it here, and starts it again when done)
  if ServiceExists and not StopService then
  begin
    Result := 'The StormAmp service would not stop, so its files can''t be replaced. Stop it in Windows'' Services window and try again.';
    Exit;
  end;
  if WizardSilent then
  begin
    // (InitializeSetup checked it with nothing on screen; this only settles the folder to write down)
    if ExpandConstant('{param:DATA|}') <> '' then DataPage.Values[0] := RemoveBackslashUnlessRoot(ExpandConstant('{param:DATA}'))
    else DataPage.Values[0] := DataAlreadyHere;
    OldData := RemoveBackslashUnlessRoot(DataAlreadyHere);
    if (ExpandConstant('{param:MOVEDATA|}') = '1') and (OldData <> '') and (CompareText(OldData, DataPage.Values[0]) <> 0) and FileExists(AddBackslash(OldData) + 'settings.json') then
      MoveDataTo := DataPage.Values[0];
    Exit;
  end;
  if (Result = '') and (Within(DataPage.Values[0], WizardDirValue) or Within(WizardDirValue, DataPage.Values[0])) then
    Result := 'The data folder can''t be in the program folder (or hold it).';
  if (Result = '') and IsProgramFolder(DataPage.Values[0]) then
    Result := 'That is a program folder (it has app.py in it), not a data folder.';
end;

function RunsAs: String;
begin
  if ModePage.SelectedValueIndex = 1 then Result := 'Windows Service' else Result := 'Tray App Only';
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := MemoDirInfo + NewLine;
  if MovingFrom(WizardDirValue) <> '' then Result := Result + Space + '(moved from ' + MovingFrom(WizardDirValue) + ')' + NewLine;
  Result := Result + NewLine + 'Data folder:' + NewLine + Space + DataPage.Values[0] + NewLine;
  if MoveDataTo <> '' then Result := Result + Space + '(moved from ' + OldData + ', once StormAmp is running)' + NewLine;
  Result := Result + NewLine +
    'Runs as:' + NewLine + Space + RunsAs + NewLine + NewLine + MemoTasksInfo;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Lines: TArrayOfString;
  ResultCode: Integer;
  Was: AnsiString;
begin
  if CurStep = ssPostInstall then
  begin
    SetArrayLength(Lines, 1);
    // (a move: it starts on the folder it has, and moves it from there)
    if MoveDataTo <> '' then Lines[0] := OldData else Lines[0] := DataPage.Values[0];
    ForceDirectories(Lines[0]);
    if not SaveStringsToUTF8File(DataFile, Lines, False) then
    begin
      Log('StormAmp: couldn''t write ' + DataFile);
      SuppressibleMsgBox('Couldn''t write ' + DataFile + ': StormAmp won''t know where its data is.', mbError, MB_OK, IDOK);
    end;
    if OldApp <> '' then
    begin
      // (moved: Settings > Move StormAmp offers to remove the old folder. Its uninstaller goes now: it would take
      // away this install's entry and start-up value. Roll Back's list of the version kept comes along)
      Lines[0] := OldApp;
      SaveStringsToUTF8File(ExpandConstant('{app}\moved-from.txt'), Lines, False);
      CopyFile(AddBackslash(OldApp) + 'previous-files.sha256', ExpandConstant('{app}\previous-files.sha256'), False);
      // (and an earlier move of the data, so its old folder can still be gone back to, or removed)
      if LoadStringFromFile(AddBackslash(OldApp) + 'data-move.json', Was) and (Pos('"done"', String(Was)) > 0) then
      begin
        CopyFile(AddBackslash(OldApp) + 'data-move.json', ExpandConstant('{app}\data-move.json'), False);
        CopyFile(AddBackslash(OldApp) + 'data-move-files.json', ExpandConstant('{app}\data-move-files.json'), False);
      end;
      DeleteFile(AddBackslash(OldApp) + 'unins000.exe');
      DeleteFile(AddBackslash(OldApp) + 'unins000.dat');
      if not Exec(ExpandConstant('{app}\StormAmpService.exe'), '--moved-from "' + OldApp + '"', ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) then ResultCode := -1;
      if ResultCode <> 0 then
        SuppressibleMsgBox('StormAmp was moved, but its Windows service still runs from ' + OldApp + '. To finish, open {#AppTitle} Service Mode in the Start menu: it offers to bring the service here.', mbError, MB_OK, IDOK);
    end;
    if MoveDataTo <> '' then
    begin
      if not Exec(ExpandConstant('{app}\python\python.exe'), '"' + ExpandConstant('{app}\moving.py') + '" --setup-move "' + MoveDataTo + '" "' + ExpandConstant('{tmp}\move.txt') + '"',
        ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, ResultCode) then ResultCode := -1;
      if ResultCode <> 0 then
      begin
        MoveDataTo := '';
        if not LoadStringsFromFile(ExpandConstant('{tmp}\move.txt'), Lines) or (GetArrayLength(Lines) = 0) then
        begin
          SetArrayLength(Lines, 1);
          Lines[0] := 'it couldn''t be checked (' + IntToStr(ResultCode) + ')';
        end;
        Log('StormAmp: the data can''t be moved: ' + Lines[0]);
        SuppressibleMsgBox('StormAmp is installed, but its data stays in ' + OldData + ': ' + Lines[0] + '.' + #13#10#13#10 +
          'You can move it another time in Settings > Move StormAmp.', mbError, MB_OK, IDOK);
      end;
    end;
    // The choice on the page, carried out now the files and data-folder.txt are in place. Never in a silent install:
    // nobody is there for its prompts, and an update keeps the way it runs.
    if (not WizardSilent) and (ModePage.SelectedValueIndex = 1) and not ServiceHere then
      Exec(ExpandConstant('{app}\StormAmpService.exe'), '--setup on', ExpandConstant('{app}'), SW_SHOW, ewWaitUntilTerminated, ResultCode)
    else if (not WizardSilent) and (ModePage.SelectedValueIndex = 0) and ServiceExists then
      Exec(ExpandConstant('{app}\StormAmpService.exe'), '--setup off', ExpandConstant('{app}'), SW_SHOW, ewWaitUntilTerminated, ResultCode)
    else if ServiceStopped then
      Exec(ExpandConstant('{sys}\sc.exe'), 'start {#ServiceName}', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  end;
end;

// Uninstalling takes the service away first (Windows asks for admin), or it would be left pointing at nothing.
// Said no: nothing is uninstalled. The data folder is never touched.
function InitializeUninstall: Boolean;
var
  Code: Integer;
begin
  Result := True;
  if not ServiceExists then Exit;
  ShellExec('runas', ExpandConstant('{app}\StormAmpService.exe'), '--uninstall', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := not ServiceExists;
  if not Result then
    SuppressibleMsgBox('StormAmp runs as a Windows service, and it has to be removed first, which needs admin. Nothing was uninstalled.', mbError, MB_OK, IDOK);
end;
