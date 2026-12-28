#!/usr/bin/env bash
# Installe et lance DTK Enterprise en une commande :  ./setup.sh
set -e
cd "$(dirname "$0")/server"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js est requis. Installe-le depuis https://nodejs.org (version 18+), puis relance ./setup.sh"
  exit 1
fi
echo "→ Installation des dépendances…"
npm install
if [ ! -f .env ]; then
  cp .env.example .env
  echo "→ Fichier server/.env créé. Ouvre-le et colle TA clé API Claude (ANTHROPIC_API_KEY) pour activer les scènes RP."
fi
echo "→ Démarrage du serveur… (Ctrl+C pour arrêter)"
echo "→ Ouvre ensuite http://localhost:8787 dans ton navigateur."
npm start
