@echo off
setlocal
title Installation MiawRPC
cd /d "%~dp0server"
if errorlevel 1 (
  echo Dossier server introuvable. Verifie que l'archive est complete.
  pause
  exit /b 1
)
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Node.js 22 ou superieur est requis. Installe-le depuis https://nodejs.org/
  pause
  exit /b 1
)
node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo Node.js 22 ou superieur est requis. Mets Node.js a jour depuis https://nodejs.org/
  pause
  exit /b 1
)
call npm.exe install --omit=dev
if errorlevel 1 (
  echo Echec de npm install. Verifie la connexion reseau et le journal ci-dessus.
  pause
  exit /b 1
)
echo Installation terminee. Lance Config-MiawRPC.bat.
pause
