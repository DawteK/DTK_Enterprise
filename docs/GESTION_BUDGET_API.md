# Gestion du budget API — DTK Enterprise

## Fonctionnement actuel

Le serveur utilise `server/budget.js` pour réserver une enveloppe avant les transactions externes RP, TTS et STT.

- Les réservations et écritures sont synchrones dans le processus Node local.
- Une réservation est refusée si le montant déjà dépensé, les réservations actives et le nouveau montant dépassent `MONTHLY_BUDGET`.
- Une réponse Anthropic contenant les données `usage` est comptabilisée à partir des tokens retournés par le fournisseur.
- Les coûts TTS et STT sont estimés à partir des paramètres configurés dans `.env`. Pour STT, la durée mesurée côté navigateur est transmise au serveur ; les anciens clients sans cette donnée utilisent un repli approximatif fondé sur la taille du fichier compressé.
- Les réservations sont libérées en cas d'erreur connue et expirent après 30 minutes si le processus s'arrête avant leur résolution.
- Le journal `usage-ledger.json` conserve au maximum 1 000 entrées de comptabilité, sans contenu de conversation ni clé API.
- `GET /api/usage` expose le montant dépensé, les réservations, le disponible et le nombre de transactions comptabilisées par type.

## Paramètres

- `MONTHLY_BUDGET` : plafond mensuel dans la devise utilisée par les tarifs configurés.
- `PRICE_IN` et `PRICE_OUT` : prix Anthropic par million de tokens d'entrée et de sortie.
- `RP_INPUT_RESERVE_FACTOR` : marge appliquée à l'estimation du volume d'entrée RP avant envoi.
- `TTS_PRICE_PER_1K_CHARS` : estimation TTS par millier de caractères.
- `STT_PRICE_PER_MIN` : estimation STT par minute.

Les prix doivent correspondre au fournisseur, au modèle, à la devise et à la grille tarifaire réellement utilisés. Les valeurs de l'exemple ne constituent pas une garantie tarifaire.

## Limites connues

- Les prix TTS/STT restent des estimations configurables ; ils ne sont pas confirmés par une facture fournisseur. La durée STT est mesurée par MediaRecorder pour les clients V0.10.0 ; elle reste une donnée déclarative transmise par le navigateur.
- L'estimation des tokens RP avant l'appel est prudente, mais le coût réel peut dépasser la réservation si la tokenisation diffère fortement de l'estimation. Le montant réel est comptabilisé après réponse ; les appels suivants sont alors bloqués si le plafond est atteint.
- Les réservations sont conçues pour une instance locale unique du serveur. Elles ne constituent pas un verrou distribué entre plusieurs processus ou machines partageant le même dossier.
- Une réservation abandonnée peut rester comptée jusqu'à son expiration de 30 minutes.
- Les anciennes dépenses présentes dans `usage.json` sont conservées, mais le nombre de transactions par type ne peut être connu rétroactivement.

## Vérifications nécessaires avant production

- Confirmer les prix et la devise dans les consoles Anthropic, OpenAI et ElevenLabs.
- Tester les appels réels avec des clés de test et des budgets très faibles.
- Vérifier la concordance entre les tokens Anthropic, les montants du tableau de bord et la facturation fournisseur.
- Tester les erreurs réseau, les interruptions de processus et plusieurs requêtes simultanées.


## Version V0.10.0 — affichage et voix

L'onglet Finances présente séparément les fonds KSP et la consommation des services IA. Le panneau API affiche dépenses, réservations, disponible, progression et transactions comptabilisées par service. `BILLING_CURRENCY` sert uniquement d'étiquette : aucune conversion monétaire n'est effectuée.

La durée d'enregistrement STT est mesurée dans le navigateur puis transmise avec l'audio via `X-DTK-Audio-Duration-Ms`. Le serveur applique `STT_MAX_AUDIO_MINUTES` (10 minutes par défaut, maximum configurable limité à 30) et réserve le coût estimé avant d'envoyer l'audio au fournisseur. Un ancien client sans durée fournit un fallback approximatif à partir de la taille compressée.



## Requêtes RP et connexions interrompues

Les appels RP utilisent `API_TIMEOUT_MS` (60 secondes par défaut, valeur configurable de 5 à 120 secondes). Une transaction RP n'est jamais automatiquement renvoyée après un échec réseau ou un délai dépassé : le fournisseur peut avoir accepté la première requête avant la coupure. Dans ce cas, DTK conserve une estimation de coût au lieu de risquer une deuxième facturation. Le directeur peut choisir de renvoyer son message manuellement.
