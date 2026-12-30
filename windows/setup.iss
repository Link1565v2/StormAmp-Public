; StormAmp Player's installer (2026-11-13), built by windows\publish.ps1 with Inno Setup 6 (ISCC.exe):
; dist\StormAmpSetup.exe, also put in ..\pcapp for the server to offer (app.py /api/app/windows-setup.exe).
; - For this Windows user only, no admin. The person chooses the folder (%LOCALAPPDATA%\Programs\StormAmp Player to
;   start with): any their Windows user can write to, since the app replaces its own file when it updates itself
;   (Updater.cs); one it can't is refused, saying why. Start menu and desktop shortcuts and Start with Windows are
;   each their choice too. Installed Apps entry.
; - What it needs from Microsoft, fetched if it isn't there: the .NET 8 Desktop Runtime (Windows asks for admin
;   that once: it's for the whole PC) and WebView2 (Windows 11 has it).
; - Uninstalling leaves the person's settings and downloads (%LOCALAPPDATA%\StormAmp Player, the download folder)
;   and takes away Start with Windows.
#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef AppMutexName
  #define AppMutexName "StormAmpPlayerRunning"
#endif
#ifndef Dist
  #define Dist "dist\StormAmp Player"
#endif

[Setup]
AppId={{6E1F3C52-8A0B-4D7E-9C41-57A3B0F2D8E6}
AppName=StormAmp Player
AppVersion={#AppVersion}
AppVerName=StormAmp Player {#AppVersion}
AppPublisher=StormAmp
VersionInfoVersion={#AppVersion}
DefaultDirName={autopf}\StormAmp Player
DisableDirPage=no
UsePreviousAppDir=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=dist
OutputBaseFilename=StormAmpSetup
SetupIconFile=StormAmpPlayer\app.ico
UninstallDisplayIcon={app}\StormAmpPlayer.exe
UninstallDisplayName=StormAmp Player
AppMutex={#AppMutexName}
CloseApplications=yes
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern

[Tasks]
Name: startmenu; Description: "Put StormAmp Player in the Start menu"
Name: desktopicon; Description: "Put StormAmp Player on the desktop"; Flags: unchecked
Name: startup; Description: "Start StormAmp Player with Windows (in the tray)"; Flags: unchecked

[Files]
Source: "{#Dist}\StormAmpPlayer.exe"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
; (an update installed by the app itself leaves the old file once, until its next start)
Type: files; Name: "{app}\StormAmpPlayer.exe.old"

[Icons]
Name: "{userprograms}\StormAmp Player"; Filename: "{app}\StormAmpPlayer.exe"; Tasks: startmenu
Name: "{userdesktop}\StormAmp Player"; Filename: "{app}\StormAmpPlayer.exe"; Tasks: desktopicon

[Registry]
; Start with Windows: the app's own switch (Settings › App) writes the same value; uninstalling takes it away
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "StormAmp Player"; ValueData: """{app}\StormAmpPlayer.exe"" --hidden"; Tasks: startup
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: none; ValueName: "StormAmp Player"; Flags: uninsdeletevalue dontcreatekey

[Run]
Filename: "{app}\StormAmpPlayer.exe"; Description: "Open StormAmp Player"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{app}\StormAmpPlayer.exe.old"

[Code]
const
  DotNetUrl = 'https://aka.ms/dotnet/8.0/windowsdesktop-runtime-win-x64.exe';
  WebView2Url = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703';
  WebView2Id = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

var
  DownloadPage: TDownloadWizardPage;

function HasDotNet8Desktop: Boolean;
var
  F: TFindRec;
begin
  Result := False;
  if FindFirst(ExpandConstant('{commonpf64}\dotnet\shared\Microsoft.WindowsDesktop.App\8.*'), F) then
  begin
    try
      repeat
        if F.Attributes and FILE_ATTRIBUTE_DIRECTORY <> 0 then Result := True;
      until Result or not FindNext(F);
    finally
      FindClose(F);
    end;
  end;
end;

function WebView2At(Root: Integer; Key: String): Boolean;
var
  V: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0');
end;

function HasWebView2: Boolean;
begin
  Result := WebView2At(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\' + WebView2Id)
    or WebView2At(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\' + WebView2Id)
    or WebView2At(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\' + WebView2Id);
end;

procedure InitializeWizard;
begin
  DownloadPage := CreateDownloadPage('Getting what StormAmp Player needs', 'Downloading from Microsoft…', nil);
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := MemoDirInfo + NewLine + NewLine + MemoTasksInfo;
  if not HasDotNet8Desktop then
    Result := Result + NewLine + NewLine + 'Also: Microsoft .NET 8 Desktop Runtime (about 55 MB, downloaded from Microsoft; Windows asks for permission to install it).';
  if not HasWebView2 then
    Result := Result + NewLine + NewLine + 'Also: Microsoft Edge WebView2 (downloaded from Microsoft).';
end;

function RunIt(Verb, FileName, Params: String): Boolean;
var
  Code: Integer;
begin
  Result := ShellExec(Verb, FileName, Params, '', SW_SHOW, ewWaitUntilTerminated, Code) and ((Code = 0) or (Code = 3010) or (Code = 1641));
end;

// The chosen folder (or the nearest one above it that's there already, if it isn't yet): can this Windows user write
// in it? (Program Files and the like: no, without admin; and the app updates itself by replacing its own file there.)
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

function NextButtonClick(CurPageID: Integer): Boolean;
var
  NeedNet, NeedWv: Boolean;
begin
  Result := True;
  if CurPageID = wpSelectDir then
  begin
    if not CanWriteIn(WizardDirValue) then
    begin
      MsgBox('Your Windows user can''t write in that folder without admin (Program Files is like that), and StormAmp Player needs to: it updates itself by replacing its own file there.' + #13#10#13#10 +
        'Choose a folder of your own instead, for example in your user folder or on another drive.', mbError, MB_OK);
      Result := False;
    end;
    Exit;
  end;
  if CurPageID <> wpReady then Exit;
  NeedNet := not HasDotNet8Desktop;
  NeedWv := not HasWebView2;
  if not (NeedNet or NeedWv) then Exit;
  DownloadPage.Clear;
  if NeedNet then DownloadPage.Add(DotNetUrl, 'windowsdesktop-runtime-8-x64.exe', '');
  if NeedWv then DownloadPage.Add(WebView2Url, 'MicrosoftEdgeWebview2Setup.exe', '');
  DownloadPage.Show;
  try
    try
      DownloadPage.Download;
    except
      SuppressibleMsgBox('Couldn''t download what StormAmp Player needs from Microsoft: ' + GetExceptionMessage + #13#10#13#10 + 'Check the connection and try again.', mbError, MB_OK, IDOK);
      Result := False;
      Exit;
    end;
    if NeedWv then
    begin
      DownloadPage.SetText('Installing Microsoft Edge WebView2…', '');
      if not RunIt('', ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install') and not HasWebView2 then
      begin
        SuppressibleMsgBox('Microsoft Edge WebView2 didn''t install, and StormAmp Player needs it. Try again, or install it from Microsoft (search "WebView2 Runtime").', mbError, MB_OK, IDOK);
        Result := False;
        Exit;
      end;
    end;
    if NeedNet then
    begin
      DownloadPage.SetText('Installing Microsoft .NET 8 Desktop Runtime…', 'Windows asks for permission: it''s installed for the whole PC.');
      if not RunIt('runas', ExpandConstant('{tmp}\windowsdesktop-runtime-8-x64.exe'), '/install /passive /norestart') and not HasDotNet8Desktop then
      begin
        SuppressibleMsgBox('The .NET 8 Desktop Runtime didn''t install (it needs Windows'' permission), and StormAmp Player needs it. Run this setup again to try again.', mbError, MB_OK, IDOK);
        Result := False;
        Exit;
      end;
    end;
  finally
    DownloadPage.Hide;
  end;
end;
