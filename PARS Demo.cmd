@echo off
chcp 65001 >nul
title PARS Meeting Demo
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js bulunamadi. Node 24 veya ustunu https://nodejs.org adresinden kurun. & pause & exit /b 1)
node -e "process.exit(+process.versions.node.split('.')[0]>=24?0:1)" || (echo Node 24 veya ustu gerekli. & node --version & pause & exit /b 1)
if not exist "node_modules\ws" (echo Paketler kuruluyor... & call npm ci --no-audit --no-fund || (pause & exit /b 1))
if not exist "bin\pars-asr.exe" echo Uyari: bin\pars-asr.exe yok, konusma tanima kapali. README "Sesi yaziya dokmek icin" bolumune bakin.
node server\index.js --open --demo
if errorlevel 1 pause
