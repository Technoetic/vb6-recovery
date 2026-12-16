@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_OPTIONS="
set "NODE_PATH="
set "VB6_SCRIPT=%~dp0bin\vb6-recovery.mjs"
set "VB6_NODE=%~dp0runtime\node.exe"
if exist "%VB6_NODE%" goto ready
for %%N in (node.exe) do set "VB6_NODE=%%~$PATH:N"
if defined VB6_NODE goto ready
echo Node.js 22.16 or newer is required. Use the Windows x64 portable release.
set "rc=1"
goto done

:ready
if "%~1"=="" goto choose
if not "%~2"=="" goto several
"%VB6_NODE%" "%VB6_SCRIPT%" recover -- "%~f1"
set "rc=%errorlevel%"
goto done

:choose
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -STA -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $pick=New-Object System.Windows.Forms.OpenFileDialog; $pick.Title='Choose one authorized VB5 or VB6 program for static recovery'; $pick.Filter='VB5/6 files (*.exe, *.dll, *.ocx)|*.exe;*.dll;*.ocx|All files (*.*)|*.*'; if ($pick.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {exit 0}; & $env:VB6_NODE $env:VB6_SCRIPT recover -- $pick.FileName; exit $LASTEXITCODE"
set "rc=%errorlevel%"
goto done

:several
echo Drop a single file at a time.
set "rc=2"

:done
if not defined VB6_NO_PAUSE pause
exit /b %rc%
