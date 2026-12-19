@echo off
rem Windows: double-click to play. Same as ./commander on macOS and Linux (scripts\launch.mjs).
rem One line on purpose: cmd reads a batch file as it runs, and an update may rewrite this one.
(node "%~dp0scripts\launch.mjs" %* || pause) & exit /b
