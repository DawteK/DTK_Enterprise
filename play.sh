#!/usr/bin/env bash
# DTK Enterprise — tout en un : installe, démarre le serveur ET le pont KSP, ouvre le jeu.
#   ./play.sh
ROOT="$(cd "$(dirname "$0")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js est requis (18+). Installe-le depuis https://nodejs.org puis relance ./play.sh"
  exit 1
fi

# --- Serveur : dépendances + .env ---
if [ ! -d "$ROOT/server/node_modules" ]; then
  echo "→ Installation des dépendances du serveur…"
  ( cd "$ROOT/server" && npm install )
fi
if [ ! -f "$ROOT/server/.env" ]; then
  cp "$ROOT/server/.env.example" "$ROOT/server/.env"
  echo "→ server/.env créé : ouvre-le et colle ta clé ANTHROPIC_API_KEY (et une clé TTS pour la voix)."
fi

# --- Pont KSP : config + dépendances (optionnel) ---
if command -v python3 >/dev/null 2>&1; then
  [ -f "$ROOT/ksp-bridge/config.ini" ] || cp "$ROOT/ksp-bridge/config.example.ini" "$ROOT/ksp-bridge/config.ini"
  python3 -m pip install -q -r "$ROOT/ksp-bridge/requirements.txt" >/dev/null 2>&1 || true
  # Mods KSP : installe le pack (kRPC, MechJeb, Contract Configurator) + les contrats DTK
  # dans GameData, si ksp_root est renseigné. Rapide et sans effet si déjà en place.
  echo "→ Vérif/install des mods KSP…"
  ( cd "$ROOT/ksp-bridge" && python3 setup_ksp.py ) || true
fi

SRV=""; BRG=""
cleanup(){ [ -n "$SRV" ] && kill "$SRV" 2>/dev/null; [ -n "$BRG" ] && kill "$BRG" 2>/dev/null; }
trap cleanup EXIT INT TERM

echo "→ Démarrage du serveur…"
( cd "$ROOT/server" && node server.js ) & SRV=$!
sleep 2

if command -v python3 >/dev/null 2>&1; then
  echo "→ Démarrage du pont KSP (serve)…"
  ( cd "$ROOT/ksp-bridge" && python3 bridge.py serve ) & BRG=$!
fi

URL="http://localhost:8787"
if command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1
elif command -v open >/dev/null 2>&1; then open "$URL" >/dev/null 2>&1
else echo "→ Ouvre $URL dans ton navigateur."; fi

echo "→ DTK Enterprise tourne sur $URL. Ctrl+C pour tout arrêter."
wait
