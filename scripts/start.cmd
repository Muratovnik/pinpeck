@echo off
setlocal
if /i "%~1"=="mcp" (
    "%~dp0node.exe" "%~dp0server.mjs" mcp
) else if /i "%~1"=="compact" (
    "%~dp0node.exe" "%~dp0server.mjs" compact
    if errorlevel 1 pause
) else (
    "%~dp0node.exe" "%~dp0server.mjs" serve
    if errorlevel 1 pause
)
