@echo off
setlocal
set "FINDER=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
for /f "tokens=*" %%i in ('"%FINDER%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath') do set "VS=%%i"
if not defined VS exit /b 1
call "%VS%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64 || exit /b 1
cl /nologo /std:c++17 /EHsc /O2 /MT /LD /guard:cf windows\thumbnail.cpp /Fo:build\thumbnail.obj /link /EXPORT:DllGetClassObject /EXPORT:DllCanUnloadNow /OUT:build\MonuThumbnail.dll ole32.lib uuid.lib windowscodecs.lib crypt32.lib gdi32.lib
exit /b %errorlevel%
