@echo off
rem Explorer puts an unquoted path on the command line, so text after an ampersand
rem would run as a second command. The raw line goes to Node in a variable, and
rem "exit" ends this whole cmd.exe before it can reach that text.
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_OPTIONS="
set "NODE_PATH="
set "cmdcmdline="
set "VB6_FILE="
set "VB6_LINE="
set "VB6_DROPPED="
set "VB6_REST="
set "VB6_SELF=%~0"
set "VB6_SCRIPT=%~dp0bin\vb6-recovery.mjs"
set "VB6_NODE=%~dp0runtime\node.exe"
if not exist "%VB6_NODE%" set "VB6_NODE="
if not defined VB6_NODE for %%N in (node.exe) do set "VB6_NODE=%%~$PATH:N"
setlocal EnableDelayedExpansion
set "VB6_LINE=!cmdcmdline!"
rem Explorer form:  cmd.exe /c ""C:\folder\Recover.cmd" C:\folder\file.exe"
set "VB6_TAIL=!VB6_LINE:*/c ""=!"
set "VB6_REST=!VB6_TAIL:*"=!"
set "VB6_FORM=!VB6_SELF!"!VB6_REST!"
if /i "!VB6_FORM!"=="!VB6_TAIL!" set "VB6_DROPPED=1"
if not defined VB6_NODE goto missing
if defined VB6_DROPPED goto dropped
setlocal DisableDelayedExpansion
if not "%~2"=="" goto several
if not "%~1"=="" set "VB6_FILE=%~f1"
setlocal EnableDelayedExpansion
if not defined VB6_FILE goto choose
"!VB6_NODE!" "!VB6_SCRIPT!" recover -- "!VB6_FILE!"
set "rc=!errorlevel!"
goto done

:dropped
set "VB6_REST=!VB6_REST: =!"
set "VB6_QUOTE=""
if "!VB6_REST!"=="!VB6_QUOTE!" goto choose
"!VB6_NODE!" "!VB6_SCRIPT!" --dropped
set "rc=!errorlevel!"
goto done

:missing
echo Node.js 22.16 or newer is required. Use the Windows x64 portable release.
set "rc=1"
goto done

:choose
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -STA -Command "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $pick=New-Object System.Windows.Forms.OpenFileDialog; $pick.Title='Choose one authorized VB5 or VB6 program for static recovery'; $pick.Filter='VB5/6 files (*.exe, *.dll, *.ocx)|*.exe;*.dll;*.ocx|All files (*.*)|*.*'; if ($pick.ShowDialog() -ne [System.Windows.Forms.DialogResult]::OK) {exit 0}; & $env:VB6_NODE $env:VB6_SCRIPT recover -- $pick.FileName; exit $LASTEXITCODE"
set "rc=%errorlevel%"
goto done

:several
echo Drop a single file at a time.
set "rc=2"

:done
if not defined VB6_NO_PAUSE pause
if defined VB6_DROPPED exit %rc%
exit /b %rc%
