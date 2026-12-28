@echo off
REM Installe et lance DTK Enterprise en une commande :  setup.bat
cd /d "%~dp0server"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est requis. Installe-le depuis https://nodejs.org (version 18+), puis relance setup.bat
  exit /b 1
)
echo Installation des dependances...
call npm install
if not exist .env (
  copy .env.example .env >nul
  echo Fichier server\.env cree. Ouvre-le et colle TA cle API Claude (ANTHROPIC_API_KEY).
)
echo Demarrage du serveur... (Ctrl+C pour arreter)
echo Ouvre ensuite http://localhost:8787 dans ton navigateur.
call npm start
