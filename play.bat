@echo off
REM DTK Enterprise — tout en un : installe, demarre le serveur ET le pont KSP, ouvre le jeu.
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est requis ^(22 ou plus^). Installe-le depuis https://nodejs.org puis relance play.bat
  pause
  exit /b 1
)

REM La voix OpenAI a besoin de Node 22 : on previent sans bloquer, le reste marche avec une version plus ancienne.
node -e "process.exit(typeof WebSocket==='undefined'?1:0)"
if errorlevel 1 (
  echo Ta version de Node.js est trop ancienne pour la nouvelle voix. Installe la version 22 ou plus depuis https://nodejs.org
  echo Le jeu demarre quand meme.
)

if not exist server\node_modules (
  echo Installation des dependances du serveur...
  call npm --prefix server install
  if errorlevel 1 (
    echo L'installation a echoue. Verifie ta connexion internet puis relance play.bat
    pause
    exit /b 1
  )
)
if not exist server\.env (
  copy server\.env.example server\.env >nul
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

REM Le serveur et le pont tournent en arriere-plan : aucune fenetre ne reste ouverte.
REM Tout le reste ^(cles, GitHub, choix de la partie^) se regle sur la page qui s'ouvre. Arret : stop.vbs
start "" wscript "%~dp0play-silent.vbs"
