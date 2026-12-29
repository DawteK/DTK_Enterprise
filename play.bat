@echo off
REM DTK Enterprise — tout en un : installe, demarre le serveur ET le pont KSP, ouvre le jeu.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est requis ^(18+^). Installe-le depuis https://nodejs.org puis relance play.bat
  pause
  exit /b 1
)

if not exist server\node_modules (
  echo Installation des dependances du serveur...
  call npm --prefix server install
)
if not exist server\.env (
  copy server\.env.example server\.env >nul
  echo server\.env cree : ouvre-le et colle ta cle ANTHROPIC_API_KEY ^(et une cle TTS pour la voix^).
)
if not exist ksp-bridge\config.ini (
  copy ksp-bridge\config.example.ini ksp-bridge\config.ini >nul
)

where python >nul 2>nul
if not errorlevel 1 (
  python -m pip install -q -r ksp-bridge\requirements.txt >nul 2>nul
  echo Verif/install des mods KSP...
  pushd ksp-bridge
  python setup_ksp.py
  popd
)

echo Demarrage du serveur...
start "DTK - serveur" cmd /c "cd /d %~dp0server && node server.js"
timeout /t 2 >nul

where python >nul 2>nul
if not errorlevel 1 (
  echo Demarrage du pont KSP...
  start "DTK - pont KSP" cmd /c "cd /d %~dp0ksp-bridge && python bridge.py serve"
)

start "" http://localhost:8787
echo.
echo DTK Enterprise tourne sur http://localhost:8787
echo Ferme les fenetres "DTK - serveur" et "DTK - pont KSP" pour tout arreter.
echo.
echo Astuce : la prochaine fois, double-clique play-silent.vbs pour tout lancer SANS
echo fenetre CMD visible (et stop.vbs pour arreter proprement).
echo.
pause
