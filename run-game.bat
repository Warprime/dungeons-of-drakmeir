@echo off
rem Dungeons of Drakmeir - run the current build locally.
rem Starts tools/serve.py and opens the harness (sandboxed like Rool) in your browser.
rem Close this window (or press Ctrl+C) to stop the server.
rem A game server still running from an earlier start is stopped first, so the tools are always current.

cd /d "%~dp0"
if not defined DRAK_PORT set DRAK_PORT=8000
if not defined PAGE set PAGE=tools/harness.html
set URL=http://localhost:%DRAK_PORT%/%PAGE%

rem Stop an older game server on this port (only Python ones; anything else is left alone).
powershell -NoProfile -Command "$ids = Get-NetTCPConnection -LocalPort %DRAK_PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; foreach ($id in $ids) { $p = Get-Process -Id $id -ErrorAction SilentlyContinue; if ($p -and $p.ProcessName -like 'python*') { Stop-Process -Id $id -Force; Write-Output ('Stopped the old game server (process ' + $id + ').') } }"
netstat -ano | findstr /r /c:":%DRAK_PORT% .*LISTENING" >nul
if %errorlevel%==0 (
    timeout /t 1 /nobreak >nul
    netstat -ano | findstr /r /c:":%DRAK_PORT% .*LISTENING" >nul
    if not errorlevel 1 (
        echo Port %DRAK_PORT% is used by another program, so the game server can't start.
        pause
        exit /b 1
    )
)

rem Find Python: the py launcher first, then python.
set PY=
where py >nul 2>nul && set PY=py -3
if not defined PY where python >nul 2>nul && set PY=python
if not defined PY (
    echo Python 3 was not found. Install it from https://www.python.org/ and try again.
    pause
    exit /b 1
)

rem Open the browser a moment after the server starts.
if not defined DRAK_NOBROWSER start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""

echo Dungeons of Drakmeir - %URL%
echo Close this window to stop the server.
echo.
%PY% tools\serve.py %DRAK_PORT% %*
if errorlevel 1 (
    echo The game server stopped.
    pause
)
