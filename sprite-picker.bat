@echo off
rem Dungeons of Drakmeir - open the Sprite Picker (pick which image each creature uses, and its size).
rem Same server as run-game.bat; close this window to stop it.
set PAGE=tools/sprite-picker.html
call "%~dp0run-game.bat" %*
