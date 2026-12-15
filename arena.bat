@echo off
rem Dungeons of Drakmeir - open the Test Arena (jump to any boss, spawn monsters, set the hero up).
rem Same server as run-game.bat; close this window to stop it.
set PAGE=tools/arena.html
call "%~dp0run-game.bat" %*
