@echo off
rem Builds StormAmp.exe (tray app that runs the server) in the app folder, with the C#
rem compiler that comes with Windows. Rebuild only after changing tools\tray\StormAmp.cs.
rem Its icon is server.ico (StormAmp's with a server badge: tools\tray\make_server_icon.ps1), so it isn't
rem taken for StormAmp Player, the Windows app (windows\StormAmpPlayer), which has the plain one.
cd /d "%~dp0.."
set CSC=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe
if not exist "%CSC%" set CSC=%WINDIR%\Microsoft.NET\Framework\v4.0.30319\csc.exe
"%CSC%" /nologo /target:winexe /optimize+ /out:StormAmp.exe /win32icon:tools\tray\server.ico ^
  /resource:tools\tray\server.ico,playlists.ico ^
  /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Core.dll /reference:System.Web.Extensions.dll /reference:System.ServiceProcess.dll /reference:System.Numerics.dll ^
  tools\tray\StormAmp.cs tools\tray\ServiceInfo.cs tools\tray\Release.cs
rem The Windows service (a choice: StormAmpService.exe --setup). A console program, so --setup can talk to the person.
"%CSC%" /nologo /target:exe /optimize+ /out:StormAmpService.exe /win32icon:tools\tray\server.ico ^
  /reference:System.Core.dll /reference:System.ServiceProcess.dll ^
  tools\tray\StormAmpService.cs tools\tray\ServiceInfo.cs
