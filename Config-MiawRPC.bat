@echo off
setlocal
if /i "%~1"=="silent" set "MIAWRPC_SILENT=1"
title MiawRPC
cd /d "%~dp0server"
if errorlevel 1 (
  echo Dossier server introuvable. Verifie que l'archive est complete.
  if not defined MIAWRPC_SILENT pause
  exit /b 1
)
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 ou superieur est requis. Installe-le depuis https://nodejs.org/
  if not defined MIAWRPC_SILENT pause
  exit /b 1
)
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 22 ou superieur est requis. Mets Node.js a jour depuis https://nodejs.org/
  if not defined MIAWRPC_SILENT pause
  exit /b 1
)
node index.js
if errorlevel 1 if not defined MIAWRPC_SILENT pause
