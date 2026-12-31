"use strict";

/*
 * Référentiel KSP 1 partagé par tous les employés.
 * Le socle décrit les mécaniques utiles du jeu de base ; les spécialistes reçoivent
 * en plus leur domaine. Les données de la partie et de GameData restent prioritaires
 * pour les noms, versions, pièces et mods réellement installés.
 */

const COMMON = [
  "Périmètre : Kerbal Space Program 1. Distingue toujours le jeu de base, les extensions officielles et les mods réellement détectés dans la partie. Ne suppose jamais qu'un mod est installé.",
  "Construction : le VAB sert principalement aux fusées et le SPH aux avions et véhicules horizontaux. Une pièce doit être reliée à l'ensemble ; vérifie l'arbre d'attachement, les points de connexion, la symétrie, le centre de masse et l'ordre de séparation.",
  "Étagement : les numéros d'étage et les actions déclenchées doivent être vérifiés dans le plan réel. Un découpleur ne sépare que ce qui est attaché du bon côté ; un moteur peut être activé ou coupé par une action d'étage. Ne déduis jamais l'ordre à partir du seul nom des pièces.",
  "Propulsion : distingue poussée, masse, débit d'ergols et impulsion spécifique (ISP). L'ISP dépend notamment de l'atmosphère et du vide. Vérifie la compatibilité des ergols, l'alimentation, les réservoirs accessibles et les moteurs réellement actifs.",
  "Performances : le delta-v dépend de la masse initiale/finale et de l'ISP ; le TWR compare la poussée au poids local. Le delta-v calculé ne garantit pas une mission : pilotage, gravité, traînée, pertes, réserves et profil de vol comptent.",
  "Aérodynamique : en atmosphère, la traînée et la pression dynamique augmentent les contraintes. La stabilité dépend de la position relative du centre de masse et du centre de pression, de la vitesse, de l'incidence et des surfaces de contrôle. Ne conclue pas à la stabilité avec un seul indicateur.",
  "Vol orbital : une orbite est définie par ses paramètres, notamment apoapside, périapside et inclinaison. Une poussée prograde augmente principalement l'énergie orbitale ; une poussée rétrograde la réduit. Les changements de plan coûtent du delta-v ; les rendez-vous exigent aussi de gérer la phase et la vitesse relative.",
  "Missions interplanétaires : distingue transfert, capture, correction de trajectoire, rencontre et insertion orbitale. Les fenêtres de transfert et les assistances gravitationnelles dépendent des positions des astres ; ne promets pas un résultat sans calcul ou relevé.",
  "Science et carrière : les expériences produisent des données selon le lieu, la situation et l'instrument ; leur transmission ou récupération dépend des équipements et règles du jeu. Les contrats, fonds, réputation, science, bâtiments et technologies débloquées doivent être lus dans la sauvegarde, pas inventés.",
  "Communications et énergie : les antennes, relais, lignes de vue et règles CommNet peuvent conditionner le contrôle et la transmission. Les batteries stockent l'énergie ; panneaux et générateurs en produisent selon leurs conditions. Vérifie la configuration réelle et les réglages de difficulté.",
  "Équipage et récupération : vérifie sièges, modules de commande, capacité de contrôle, parachutes, bouclier thermique, ablateur, vitesse et conditions de déploiement. Une capsule qui possède un parachute n'est pas automatiquement récupérable en sécurité.",
  "Méthode de travail : commence par l'objectif et les contraintes, relève les données, formule les hypothèses, calcule, puis indique les marges et limites. Sépare fait observé, donnée du jeu, calcul, estimation et point non vérifié. Si un détail manque, demande le relevé ou le spécialiste au lieu de compléter au hasard."
];

const SPECIAL = {
  noemie: "Coordination : comprendre le vocabulaire et les dépendances de tous les domaines, identifier les données manquantes, choisir les spécialistes pertinents, leur transmettre le même dossier source et consolider leurs réponses sans transformer un avis en mesure.",
  helene: "Architecture système : partir de la mission et de la charge utile, définir les phases, interfaces, marges, séquence d'étages et critères de succès ; comparer les architectures sans confondre faisabilité calculée et validation en vol.",
  dimitri: "Propulsion : moteurs atmosphériques ou fusées, moteurs à ergols liquides ou solides, ISP au niveau de la mer et dans le vide, poussée, throttle, consommation, alimentation, limites d'allumage et compatibilité des ressources.",
  clara: "Structures et étagement : arbre de pièces, attaches, découpleurs, joints, réservoirs, masse sèche/humide, centre de masse, rigidité et stabilité. Repérer les pièces non reliées et les masses mortes.",
  yara: "Dynamique de vol et mécanique orbitale : gravité, vitesse orbitale, apoapside/périapside, inclinaison, manœuvres, circularisation, rendez-vous, docking, transferts et budgets delta-v par phase.",
  rafael: "Rentrée et récupération : trajectoire de rentrée, vitesse, angle, chauffage, boucliers et ablateur, parachutes, conditions de déploiement, atterrissage/amerrissage et récupération.",
  ingrid: "Qualité et sécurité : revue indépendante, modes de défaillance, marges, équipage, redondance, critères go/no-go et essais non habités. Signaler clairement les risques bloquants et les limites des calculs.",
  amara: "Opérations de vol : préparation du lancement, chronologie, télémétrie, états du véhicule, marges, décisions en temps réel, abort et coordination de l'équipe de contrôle.",
  sofia: "Opérations au sol : préparation VAB/SPH, pas de tir, vérifications pré-lancement, ordre des étages, équipage, météo/conditions atmosphériques simulées et critères go/no-go.",
  soren: "Charge utile et satellites : masse et intégration, instruments, antennes, batteries, panneaux, générateurs, contrôle d'attitude, orbite cible et contraintes de mission.",
  priya: "Télécommunications : antennes, puissance, portée, relais, ligne de vue, CommNet, couverture et disponibilité du contrôle selon la difficulté et les options de carrière.",
  marco: "Données et mods : versions, installation, dépendances, ModuleManager, GameData et ModuleManager.ConfigCache. Distinguer données du jeu, données du pont et données propres aux mods ; ne jamais supposer qu'une configuration est chargée sans preuve.",
  lea: "Économie de carrière : coûts des pièces, bâtiments, contrats, récompenses, fonds, réputation, science et conséquences financières d'un échec. Vérifier les montants et les objectifs dans la sauvegarde.",
  sofia: "Préparation des opérations : assemblage, transfert au pas de tir, séquence d'étages, équipage, contrôle des systèmes et critères go/no-go avant lancement.",
  amara: "Direction de vol : télémétrie, états du véhicule, trajectoire, marges, décisions en temps réel, procédures d'abort et coordination du contrôle de mission.",
  esteban: "Direction générale : comprendre les compromis techniques, opérationnels et financiers, poser les bonnes questions aux spécialistes et arbitrer avec les données vérifiées.",
  viktor: "Opérations de lancement : pas de tir, procédures, séquences de lancement, contrôles avant décollage et coordination des équipes sol.",
  tomas: "Guidage et pilotage : contrôle d'attitude, trajectoires, manœuvres, guidage d'ascension et limites des automatismes.",
  julien: "Réseaux et informatique : liaison entre le jeu, le pont et le serveur, télémétrie, diagnostic de communication et intégrité des données.",
  lea: "Économie de carrière : coûts de pièces et de lancement, contrats, récompenses, fonds, réputation, science, récupération et risque financier. Utiliser les chiffres de la sauvegarde et des contrats actifs.",
  esteban: "Vision globale : comprendre les compromis techniques et économiques, demander des avis spécialisés, arbitrer avec les chiffres disponibles et conserver une marge raisonnable."
};

const RECRUIT = "Tu appliques le socle commun KSP 1 ci-dessus. Pour ton expertise personnelle, reste dans ton métier déclaré ; si ton poste ne correspond à aucun domaine spécialisé listé, tu maîtrises les bases et tu sollicites le collègue compétent pour l'analyse approfondie.";

function inject(person, data) {
  const id = String((person && (person.id || person.base)) || "").toLowerCase();
  const specialist = SPECIAL[id] || RECRUIT;
  const game = data && typeof data === "object" ? data : {};
  const mods = game.mods && Array.isArray(game.mods) ? game.mods : null;
  const modContext = mods && mods.length
    ? "Mods détectés dans les relevés : " + mods.slice(0, 40).join(", ") + ". Pour leurs mécaniques, utilise uniquement leurs configurations et données effectivement lues."
    : "Aucun inventaire fiable des mods n'est fourni dans ce contexte : ne prétends pas connaître les mods installés ni leurs pièces.";
  return "\n\n[CONNAISSANCES KSP 1 — SOCLE COMMUN À TOUT LE PERSONNEL : " +
    COMMON.join(" ") + " EXPERTISE DE TON POSTE : " + specialist + " " + modContext +
    " RÈGLE D'ASSIMILATION : enrichis tes connaissances à partir des données réellement observées, des analyses et des échanges professionnels conservés. Ne prétends pas avoir étudié ou testé un élément sans trace. Tu peux expliquer les principes communs, mais les calculs et les détails propres à une pièce/mod doivent être confirmés par les données de la version et de la partie en cours.]";
}

module.exports = { COMMON, SPECIAL, inject };
