@echo off
rem Dungeons of Drakmeir - run the current build locally.
rem Starts tools/serve.py and opens the harness (sandboxed like Rool) in your browser.
rem Close this window (or press Ctrl+C) to stop the server.

cd /d "%~dp0"
set PORT=8000
if not defined PAGE set PAGE=tools/harness.html
set URL=http://localhost:%PORT%/%PAGE%

rem Already running? Just open the browser.
netstat -ano | findstr /r /c:":%PORT% .*LISTENING" >nul
if %errorlevel%==0 (
    echo Server already running on port %PORT%.
    start "" "%URL%"
    exit /b 0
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
start "" /b cmd /c "timeout /t 1 /nobreak >nul & start "" "%URL%""

echo Dungeons of Drakmeir - %URL%
echo Close this window to stop the server.
echo.
%PY% tools\serve.py %PORT% %*
if errorlevel 1 pause
