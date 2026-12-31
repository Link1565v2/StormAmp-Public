// A folder this Windows user can't write in (Program Files): made with admin, once (31 Dec 2026, the owner's ask).
// In both installers' [Code]: installer\server.iss and windows\setup.iss.
// Setup itself stays this user's: only making the folder, and giving this user the right to change what's in it, is
// done as admin. So the shortcuts, start-up entry and Installed Apps entry are still theirs, even when somebody else's
// admin account answers Windows' question, and StormAmp's updates, which replace its own files there, never ask again.
// Only ever a new or empty folder, or one with this program in it: never Program Files itself, nor another program's.
#ifndef AdminVerb
  #define AdminVerb "runas"
#endif
var
  AdminMade: String;        // the folder made here (taken away again if nothing is installed in it)

function AdminHasThings(Dir: String): Boolean;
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

// This Windows user's SID (a name can be written several ways, and not all of them work): whoami's "name","S-1-..."
function UserSid: String;
var
  Lines: TArrayOfString;
  Code, I: Integer;
begin
  Result := '';
  if not Exec(ExpandConstant('{cmd}'), '/D /C ""' + ExpandConstant('{sys}\whoami.exe') + '" /user /fo csv /nh > "' + ExpandConstant('{tmp}\who.txt') + '""', '',
    SW_HIDE, ewWaitUntilTerminated, Code) or not LoadStringsFromFile(ExpandConstant('{tmp}\who.txt'), Lines) then Exit;
  for I := 0 to GetArrayLength(Lines) - 1 do
    if Pos('"S-1-', Lines[I]) > 0 then
      Result := RemoveQuotes(Trim(Copy(Lines[I], Pos('"S-1-', Lines[I]), Length(Lines[I]))));
end;

// Why this folder isn't one to make as admin ('': it is). Exe: the program's own file, which says a folder is ours.
function AdminRefused(Dir, Exe: String): String;
begin
  Result := '';
  if not DirExists(AddBackslash(ExtractFileDrive(Dir))) then
    Result := 'There''s no ' + ExtractFileDrive(Dir) + ' to install to. Choose another folder.'
  else if (Pos('%', Dir) > 0) or (Pos('"', Dir) > 0) then
    Result := 'Choose a folder without a % in its name.'
  else if Pos(Lowercase(AddBackslash(ExpandConstant('{win}'))), Lowercase(AddBackslash(Dir))) = 1 then
    Result := 'That folder is Windows'' own. Choose another one.'
  else if (ExtractFileDir(Dir) = Dir) or DirExists(Dir) and AdminHasThings(Dir) and not FileExists(AddBackslash(Dir) + Exe) then
    Result := Dir + ' has other things in it. Choose a folder just for {#SetupSetting("AppName")}, for example ' + AddBackslash(Dir) + '{#SetupSetting("AppName")}.';
end;

// Windows' question, then the folder. True once this user can write in it.
function MakeAsAdmin(Dir: String): Boolean;
var
  Sid: String;
  Code: Integer;
  Had: Boolean;
begin
  Result := False;
  Sid := UserSid;
  if Pos('S-1-', Sid) <> 1 then Exit;
  Had := DirExists(Dir);
  if not ShellExec('{#AdminVerb}', ExpandConstant('{cmd}'), '/D /C "(if not exist "' + Dir + '\" mkdir "' + Dir + '") && "' + ExpandConstant('{sys}\icacls.exe') + '" "' + Dir +
    '" /grant "*' + Sid + ':(OI)(CI)M" /Q"', '', SW_HIDE, ewWaitUntilTerminated, Code) then Exit;
  Log('StormAmp: ' + Dir + ' made as admin: ' + IntToStr(Code));
  Result := (Code = 0) and DirExists(Dir) and CanWriteIn(Dir);
  if Result and not Had then AdminMade := Dir;
end;

// The folder page's Next: can it be installed there? Asks for admin if that's what it takes.
function FolderReady(Dir, Exe: String): Boolean;
var
  Why: String;
begin
  Dir := RemoveBackslashUnlessRoot(Trim(Dir));
  Result := CanWriteIn(Dir);
  if Result then Exit;
  Why := AdminRefused(Dir, Exe);
  if Why <> '' then
  begin
    SuppressibleMsgBox(Why, mbError, MB_OK, IDOK);
    Exit;
  end;
  if SuppressibleMsgBox('Installing in ' + Dir + ' needs admin. Windows asks for permission next.' + #13#10#13#10 +
     'It''s asked once: your Windows user is then allowed to change this one folder, so updates install without asking again.', mbInformation, MB_OKCANCEL, IDCANCEL) <> IDOK then Exit;
  Result := MakeAsAdmin(Dir);
  if not Result then
    SuppressibleMsgBox('Windows didn''t give permission for ' + Dir + ', so nothing was installed there.' + #13#10#13#10 +
      'Click Next to be asked again, or choose a folder of your own, for example in your user folder or on another drive.', mbError, MB_OK, IDOK);
end;

// Setup closed: a folder made for it with nothing in it goes again
procedure DeinitializeSetup;
begin
  if (AdminMade <> '') and not AdminHasThings(AdminMade) then RemoveDir(AdminMade);
end;
