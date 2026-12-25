@echo off
cd /d "%~dp0"
node scripts/trial.ts
if errorlevel 1 pause
