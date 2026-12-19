@echo off
rem Dungeons of Drakmeir - open the Floor Preview (every floor of a run, fully revealed, with what is on it).
rem Same server as run-game.bat; close this window to stop it.
set PAGE=tools/floor-preview.html?dungeon=test-mine
call "%~dp0run-game.bat" %*
