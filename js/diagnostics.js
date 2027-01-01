"use strict";
/* DTK Enterprise — diagnostics intégrés.
   Les contrôles exécutés ici sont non destructifs : aucune écriture KSP, aucune modification
   de sauvegarde et aucune transmission de clé ou de contenu de carrière dans le rapport. */
(function () {
  const runButton = document.getElementById("diagnosticRun");
  const exportButton = document.getElementById("diagnosticExport");
  const resultsNode = document.getElementById("diagnosticResults");
  const summaryNode = document.getElementById("diagnosticSummary");
  const statusNode = document.getElementById("diagnosticStatus");
  if (!runButton || !resultsNode || !summaryNode) return;

  let lastReport = null;
  let running = false;

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = String(text);
    return el;
  }

  function addResult(item) {
    const card = node("article", "diagnostic-result");
    card.dataset.status = item.status;
    card.dataset.check = item.id;

    const top = node("div", "diagnostic-result-top");
    const title = node("strong", "diagnostic-result-title", item.label);
    const badge = node("span", "diagnostic-state", item.status);
    top.append(title, badge);

    card.append(top, node("div", "diagnostic-category", item.category));
    card.append(node("p", "diagnostic-detail", item.detail));
    resultsNode.append(card);
  }

  function safeMessage(error) {
    const message = error && error.message ? String(error.message) : "Contrôle impossible.";
    return message
      .replace(/sk-[A-Za-z0-9_-]{12,}/g, "[secret masqué]")
      .replace(/gh[pousr]_[A-Za-z0-9]{20,}/g, "[secret masqué]")
      .replace(/github_pat_[A-Za-z0-9_]{20,}/g, "[secret masqué]")
      .replace(/[A-Z]:\\[^\s"]+/g, "[chemin local masqué]")
      .slice(0, 220);
  }

  async function getJson(url) {
    const controller = new AbortController();
    const timer = window.setTimeout(function () { controller.abort(); }, 9000);
    try {
      const response = await fetch(url, {
        method: "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "Accept": "application/json" },
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Le service répond HTTP " + response.status + ".");
      return await response.json();
    } finally {
      window.clearTimeout(timer);
    }
  }

  function push(items, id, label, category, status, detail) {
    items.push({ id: id, label: label, category: category, status: status, detail: detail });
  }

  function syntheticChecks(items) {
    /* Banc fictif strictement en mémoire : il teste les invariants mathématiques de base.
       Il ne prétend pas valider le moteur métier complet ni les résultats d'un vrai .craft. */
    const g0 = 9.80665;
    const initialMass = 12;
    const finalMass = 3;
    const isp = 320;
    const thrust = 500;
    const deltaV = isp * g0 * Math.log(initialMass / finalMass);
    const twr = thrust / (initialMass * g0);
    const finite = [deltaV, twr].every(Number.isFinite);
    if (!finite || deltaV <= 0 || twr <= 0 || finalMass >= initialMass) {
      push(items, "synthetic", "Banc synthétique : invariants physiques", "Simulation isolée", "FAIL",
        "Les valeurs synthétiques ne respectent pas les invariants attendus.");
      return;
    }
    push(items, "synthetic", "Banc synthétique : invariants physiques", "Simulation isolée", "PASS",
      "Échantillon fictif cohérent : Δv " + Math.round(deltaV) + " m/s ; TWR " + twr.toFixed(2) +
      ". Aucun fichier, aucune carrière et aucun état métier n'ont été modifiés.");
  }

  function summarize(items) {
    return items.reduce(function (acc, item) {
      acc[item.status] = (acc[item.status] || 0) + 1;
      return acc;
    }, { PASS: 0, FAIL: 0, SKIP: 0 });
  }

  async function run() {
    if (running) return;
    running = true;
    runButton.disabled = true;
    runButton.textContent = "Contrôles en cours…";
    if (exportButton) exportButton.disabled = true;
    resultsNode.replaceChildren();
    summaryNode.textContent = "Initialisation des contrôles…";
    if (statusNode) statusNode.textContent = "Lecture seule : aucune donnée de sauvegarde ne sera modifiée.";

    const items = [];
    let health = null;

    try {
      health = await getJson("/api/status");
      if (health.server === true) {
        push(items, "api", "Serveur local", "Application", "PASS", "L’API locale répond correctement.");
      } else {
        push(items, "api", "Serveur local", "Application", "FAIL", "L’API locale ne confirme pas son état opérationnel.");
      }
    } catch (error) {
      push(items, "api", "Serveur local", "Application", "FAIL", safeMessage(error));
    }

    if (!health) {
      push(items, "runtime", "Services embarqués", "Application", "SKIP", "Dépend du serveur local, qui n’a pas répondu.");
      push(items, "staff", "Registre du personnel", "Personnel", "SKIP", "Le serveur local est indisponible.");
      push(items, "competences", "Service des compétences", "Personnel", "SKIP", "Le serveur local est indisponible.");
      push(items, "usage", "Service de données", "Persistance", "SKIP", "Le serveur local est indisponible.");
      push(items, "ksp-save", "Lecture de carrière KSP", "Kerbal Space Program", "SKIP", "Le serveur local est indisponible.");
      push(items, "ksp-live", "Télémétrie en direct", "Kerbal Space Program", "SKIP", "Le serveur local est indisponible.");
      push(items, "mod", "Mod natif DTK", "Kerbal Space Program", "SKIP", "Le serveur local est indisponible.");
      push(items, "voice", "Configuration vocale", "Audio", "SKIP", "Le serveur local est indisponible.");
      push(items, "security", "Protection des secrets", "Sécurité", "SKIP", "Le serveur local est indisponible.");
    } else {
      push(items, "runtime", "Application empaquetée", "Application",
        health.app === true ? "PASS" : "SKIP",
        health.app === true ? "Le serveur confirme le mode application DTK." : "Mode développement : contrôle du paquet EXE non applicable.");

      push(items, "bridge", "Pont Python", "Application",
        health.bridge === true ? "PASS" : "FAIL",
        health.bridge === true ? "Le pont Python embarqué est détecté." : "Le serveur ne détecte pas le pont Python.");

      try {
        const staff = await getJson("/api/staff");
        const people = staff && Array.isArray(staff.people) ? staff.people : null;
        if (!people) {
          push(items, "staff", "Registre du personnel", "Personnel", "FAIL", "La réponse ne contient pas de liste de personnes exploitable.");
        } else {
          const ids = people.map(function (person) { return String(person && person.id || "").trim(); }).filter(Boolean);
          const unique = new Set(ids);
          const active = people.filter(function (person) { return person && person.status !== "fired" && person.status !== "dismissed"; });
          const valid = people.length > 0 && ids.length === people.length && unique.size === ids.length;
          push(items, "staff", "Registre du personnel", "Personnel", valid ? "PASS" : "FAIL",
            people.length + " fiche(s), " + active.length + " personne(s) non signalée(s) comme partie(s), identifiants " +
            (valid ? "présents et uniques." : "manquants ou dupliqués."));
          const secretary = people.find(function (person) {
            const name = String(person && (person.name || person.fullName || person.id) || "")
              .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
            return name.includes("noemie") || String(person && person.id || "").toLowerCase() === "noemie";
          });
          push(items, "noemie", "Fiche de Noémie", "Personnel", secretary ? "PASS" : "FAIL",
            secretary ? "La fiche de l’interlocutrice principale est présente dans le registre." :
              "Aucune fiche identifiable comme Noémie n’a été trouvée.");

          const activePeople = people.filter(function (person) {
            return person && person.id && person.status !== "fired" && person.status !== "dismissed" && !person.visitor && !person.kerbal;
          });
          const activeById = new Map(activePeople.map(function (person) { return [person.id, person]; }));
          const roots = activePeople.filter(function (person) { return person.id === "esteban" && !person.boss; });
          function reportsToDirector(person, visited) {
            if (person.id === "esteban") return !person.boss;
            if (!person.boss || visited.has(person.id)) return false;
            const manager = activeById.get(person.boss);
            if (!manager) return false;
            const next = new Set(visited);
            next.add(person.id);
            return reportsToDirector(manager, next);
          }
          const hierarchyValid = roots.length === 1 && activePeople.length > 0 &&
            activePeople.every(function (person) { return reportsToDirector(person, new Set()); });
          push(items, "hierarchy", "Organigramme hiérarchique", "Personnel", hierarchyValid ? "PASS" : "FAIL",
            hierarchyValid ? activePeople.length + " personne(s) active(s) rattachée(s) à la direction générale ; aucun lien manquant ni cycle détecté." :
              "La hiérarchie comporte un responsable absent, un rattachement manquant, plusieurs racines ou un cycle.");
        }
      } catch (error) {
        push(items, "staff", "Registre du personnel", "Personnel", "FAIL", safeMessage(error));
        push(items, "noemie", "Fiche de Noémie", "Personnel", "SKIP", "Le registre du personnel n’a pas pu être lu.");
      }

      try {
        const competencies = await getJson("/api/competences");
        push(items, "competences", "Service des compétences", "Personnel",
          competencies && typeof competencies === "object" ? "PASS" : "FAIL",
          competencies && typeof competencies === "object" ? "Le service répond avec une structure JSON." : "Réponse de compétences invalide.");
      } catch (error) {
        push(items, "competences", "Service des compétences", "Personnel", "FAIL", safeMessage(error));
      }

      try {
        const knowledge = await getJson("/api/knowledge");
        const validKnowledge = knowledge && Array.isArray(knowledge.items) && knowledge.stats &&
          ["total", "pending", "verified", "rejected"].every(function (key) {
            return Number.isInteger(knowledge.stats[key]) && knowledge.stats[key] >= 0;
          });
        push(items, "knowledge", "Registre durable des connaissances KSP", "Intelligence",
          validKnowledge ? "PASS" : "FAIL",
          validKnowledge
            ? knowledge.stats.verified + " fait(s) vérifié(s), " + knowledge.stats.pending + " proposition(s) en attente ; aucun contenu technique n’est exporté dans le rapport."
            : "La structure ou les compteurs du registre de connaissances sont invalides.");
      } catch (error) {
        push(items, "knowledge", "Registre durable des connaissances KSP", "Intelligence", "FAIL", safeMessage(error));
      }

      try {
        const usage = await getJson("/api/usage");
        const validUsage = usage && Number.isFinite(Number(usage.spent)) && Number.isFinite(Number(usage.budget));
        push(items, "usage", "Service de données", "Persistance", validUsage ? "PASS" : "FAIL",
          validUsage ? "Le service de données répond et ses valeurs numériques sont valides (lecture seule)." :
            "Les valeurs de consommation ou de budget sont absentes ou invalides.");
      } catch (error) {
        push(items, "usage", "Service de données", "Persistance", "FAIL", safeMessage(error));
      }

      let kspDiagnostics = null;
      try {
        kspDiagnostics = await getJson("/api/diagnostics/ksp");
        push(items, "ksp-diagnostic-api", "Service de diagnostic KSP", "Kerbal Space Program", "PASS",
          "L’API de diagnostic KSP fournit un instantané expurgé, sans chemin local ni nom de sauvegarde.");
      } catch (error) {
        push(items, "ksp-diagnostic-api", "Service de diagnostic KSP", "Kerbal Space Program", "FAIL", safeMessage(error));
      }

      if (!kspDiagnostics) {
        push(items, "ksp-bridge", "Pont Python et découverte KSP", "Kerbal Space Program", "SKIP", "L’instantané détaillé du pont n’est pas disponible.");
        push(items, "ksp-save", "Sélection et lecture de carrière", "Kerbal Space Program", "SKIP", "L’instantané détaillé de la carrière n’est pas disponible.");
        push(items, "ksp-dll", "Intégrité de la DLL DTK", "Kerbal Space Program", "SKIP", "L’instantané détaillé du mod n’est pas disponible.");
        push(items, "ksp-version", "Version du mod DTK", "Kerbal Space Program", "SKIP", "L’instantané détaillé du mod n’est pas disponible.");
        push(items, "ksp-game", "Processus KSP réel", "Kerbal Space Program", "SKIP", "L’instantané détaillé du jeu n’est pas disponible.");
        push(items, "ksp-mod", "Communication avec le mod natif", "Kerbal Space Program", "SKIP", "L’instantané détaillé du mod n’est pas disponible.");
        push(items, "ksp-telemetry", "Télémétrie kRPC", "Kerbal Space Program", "SKIP", "L’instantané détaillé de la télémétrie n’est pas disponible.");
        push(items, "ksp-link", "Correspondance de la sauvegarde", "Kerbal Space Program", "SKIP", "L’instantané détaillé de la partie n’est pas disponible.");
      } else {
        const testMode = kspDiagnostics.testMode === true;
        push(items, "ksp-bridge", "Pont Python et découverte KSP", "Kerbal Space Program",
          kspDiagnostics.bridgeConnected && kspDiagnostics.kspRootConfigured ? "PASS" : "FAIL",
          kspDiagnostics.bridgeConnected && kspDiagnostics.kspRootConfigured ?
            "Le pont embarqué publie un dossier KSP." : "Le pont ne publie pas de dossier KSP utilisable.");

        if (!kspDiagnostics.selectedSaveConfigured) {
          push(items, "ksp-save", "Sélection et lecture de carrière", "Kerbal Space Program", "SKIP",
            "Aucune sauvegarde n’est sélectionnée dans DTK.");
        } else if (!kspDiagnostics.selectedSaveFound) {
          push(items, "ksp-save", "Sélection et lecture de carrière", "Kerbal Space Program", "FAIL",
            "La sauvegarde sélectionnée n’est pas présente dans la liste fournie par le pont.");
        } else if (kspDiagnostics.parsedSaveMatchesSelection) {
          push(items, "ksp-save", "Sélection et lecture de carrière", "Kerbal Space Program", "PASS",
            "La carrière sélectionnée est trouvée et ses données récentes correspondent à cette sélection.");
        } else {
          push(items, "ksp-save", "Sélection et lecture de carrière", "Kerbal Space Program", "SKIP",
            "La sauvegarde est découverte ; sa lecture récente n’est pas encore confirmée.");
        }

        if (kspDiagnostics.dllHashesMatch === true) {
          push(items, "ksp-dll", "Intégrité de la DLL DTK", "Kerbal Space Program", "PASS",
            "La DLL installée dans GameData est identique à celle livrée avec l’application (SHA-256).");
        } else if (kspDiagnostics.dllHashesMatch === false) {
          push(items, "ksp-dll", "Intégrité de la DLL DTK", "Kerbal Space Program", "FAIL",
            "La DLL installée ne correspond pas à celle de l’application.");
        } else {
          push(items, "ksp-dll", "Intégrité de la DLL DTK", "Kerbal Space Program", "SKIP",
            "La comparaison SHA-256 nécessite les deux DLL accessibles.");
        }

        if (kspDiagnostics.versionsMatch === true) {
          push(items, "ksp-version", "Version du mod DTK", "Kerbal Space Program", "PASS",
            "Les fichiers de version du paquet et du GameData correspondent.");
        } else if (kspDiagnostics.versionsMatch === false) {
          push(items, "ksp-version", "Version du mod DTK", "Kerbal Space Program", "FAIL",
            "La version du mod installé diffère de celle attendue par l’application.");
        } else {
          push(items, "ksp-version", "Version du mod DTK", "Kerbal Space Program", "SKIP",
            "Les deux fichiers de version ne sont pas disponibles pour comparaison.");
        }

        push(items, "ksp-game", "Processus KSP réel", "Kerbal Space Program",
          testMode ? "SKIP" : kspDiagnostics.gameRunning ? "PASS" : "SKIP",
          testMode ? "Mode de test synthétique : aucun vrai processus KSP n’est exigé." :
            kspDiagnostics.gameRunning ? "Le processus KSP est détecté." : "KSP n’est pas lancé ; le contrôle en direct est différé.");

        push(items, "ksp-mod", "Communication avec le mod natif", "Kerbal Space Program",
          testMode || !kspDiagnostics.gameRunning ? "SKIP" : kspDiagnostics.modReady ? "PASS" : "FAIL",
          testMode ? "Le contrôle du mod chargé dans le vrai jeu est ignoré en mode synthétique." :
            !kspDiagnostics.gameRunning ? "Lance KSP pour vérifier le mod chargé." :
              kspDiagnostics.modReady ? "Le mod natif répond avec la version attendue." : "Le mod natif ne confirme pas son état prêt.");

        push(items, "ksp-telemetry", "Télémétrie kRPC", "Kerbal Space Program",
          testMode || !kspDiagnostics.gameRunning ? "SKIP" : kspDiagnostics.telemetryLive ? "PASS" : "FAIL",
          testMode ? "La télémétrie d’un vrai vol est ignorée en mode synthétique." :
            !kspDiagnostics.gameRunning ? "Lance KSP et charge une partie pour vérifier kRPC." :
              kspDiagnostics.telemetryLive ? "Des données de télémétrie sont disponibles." :
                "Aucune télémétrie kRPC récente n’est disponible.");

        push(items, "ksp-link", "Correspondance de la sauvegarde", "Kerbal Space Program",
          testMode || !kspDiagnostics.gameRunning ? "SKIP" :
            kspDiagnostics.linkMismatch ? "FAIL" :
              kspDiagnostics.selectedSaveMatchesMod ? "PASS" : "SKIP",
          testMode ? "Le contrôle de correspondance réelle est ignoré en mode synthétique." :
            !kspDiagnostics.gameRunning ? "Lance KSP pour comparer la partie ouverte à celle de DTK." :
              kspDiagnostics.linkMismatch ? "Le jeu et DTK ne pointent pas vers la même sauvegarde." :
                kspDiagnostics.selectedSaveMatchesMod ? "Le mod confirme la sauvegarde sélectionnée dans DTK." :
                  "La correspondance n’est pas encore confirmée par le mod.");
      }

      const provider = String(health.ttsProvider || "none").toLowerCase();
      if (provider === "none" || !provider) {
        push(items, "voice", "Configuration vocale", "Audio", "SKIP", "Aucun fournisseur vocal n’est configuré ; aucun son n’a été émis.");
      } else {
        push(items, "voice", "Configuration vocale", "Audio",
          health.tts === true ? "PASS" : "FAIL",
          health.tts === true ? "Le fournisseur vocal est configuré. La lecture audio réelle reste à tester." :
            "Un fournisseur est sélectionné, mais sa configuration n’est pas confirmée.");
      }

      const serialized = JSON.stringify(health);
      const secretLeak = /sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}/.test(serialized);
      push(items, "security", "Protection des secrets", "Sécurité",
        secretLeak ? "FAIL" : "PASS",
        secretLeak ? "Une chaîne ressemblant à un secret apparaît dans la réponse de statut." :
          "La réponse de statut ne contient aucune clé API ou jeton reconnaissable.");
      push(items, "vault", "Coffre de clés Windows", "Sécurité",
        health.app !== true || !/win/i.test(navigator.userAgent) ? "SKIP" : health.vault === true ? "PASS" : "FAIL",
        health.app !== true || !/win/i.test(navigator.userAgent) ? "Contrôle spécifique Windows/EXE non applicable." :
          health.vault === true ? "Le coffre sécurisé Windows est actif." : "Le coffre sécurisé Windows n’est pas confirmé.");
    }

    try {
      const available = !!(window.localStorage && typeof window.localStorage.length === "number");
      push(items, "browser-storage", "Accès au stockage local", "Persistance", available ? "PASS" : "FAIL",
        available ? "Le stockage du profil est accessible en lecture ; aucune donnée n’a été modifiée." :
          "Le stockage local du profil n’est pas accessible.");
    } catch (error) {
      push(items, "browser-storage", "Accès au stockage local", "Persistance", "FAIL", safeMessage(error));
    }

    const mediaAvailable = !!(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");
    push(items, "microphone-api", "API microphone", "Audio", mediaAvailable ? "PASS" : "SKIP",
      mediaAvailable ? "L’API microphone est disponible. Aucune permission n’a été demandée et aucun enregistrement n’a été lancé." :
        "API microphone indisponible dans ce contexte.");

    syntheticChecks(items);

    items.forEach(addResult);
    const counts = summarize(items);
    const total = items.length;
    const overall = counts.FAIL ? "FAIL" : counts.SKIP ? "PARTIAL" : "PASS";
    summaryNode.textContent = counts.PASS + " réussi(s) · " + counts.FAIL + " échec(s) · " + counts.SKIP + " ignoré(s) — " + total + " contrôles terminés";
    summaryNode.dataset.state = overall;
    if (statusNode) statusNode.textContent = overall === "PARTIAL" ? "Diagnostic partiel : certains contrôles nécessitent KSP, un vol actif ou une configuration complémentaire. Aucun test ignoré n’est considéré comme réussi." : "Contrôle terminé en lecture seule. Aucune donnée de sauvegarde n’a été modifiée.";
    lastReport = {
      product: "DTK Enterprise",
      reportType: "diagnostic-read-only",
      generatedAt: new Date().toISOString(),
      overall: overall,
      counts: counts,
      results: items
    };
    if (exportButton) exportButton.disabled = false;
    runButton.disabled = false;
    runButton.textContent = "Relancer les contrôles";
    running = false;
  }

  runButton.addEventListener("click", function () {
    run().catch(function (error) {
      summaryNode.textContent = "Échec du centre de diagnostic.";
      if (statusNode) statusNode.textContent = safeMessage(error);
      runButton.disabled = false;
      runButton.textContent = "Réessayer";
      running = false;
    });
  });

  if (exportButton) exportButton.addEventListener("click", function () {
    if (!lastReport) return;
    const blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = node("a");
    link.href = url;
    link.download = "DTK-diagnostic-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  });
})();