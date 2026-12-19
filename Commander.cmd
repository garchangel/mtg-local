@echo off
rem Windows: double-click to play. Same as ./commander on macOS and Linux (scripts\launch.mjs).
node "%~dp0scripts\launch.mjs" %*
if errorlevel 1 pause
