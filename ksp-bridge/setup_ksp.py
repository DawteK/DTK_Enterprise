#!/usr/bin/env python3
"""
Installateur des mods KSP nécessaires au pont, via CKAN (le gestionnaire de mods de KSP,
qui gère versions et dépendances). Installe kRPC et MechJeb2 depuis CKAN, puis ajoute
kRPC.MechJeb (repli : dernière release GitHub copiée dans GameData/kRPC si CKAN ne l'a pas).

Usage :
    python setup_ksp.py            # installe les mods
    python setup_ksp.py --check    # vérifie seulement ce qui est déjà en place

Config lue dans config.ini :
    [ksp] ksp_root = ...   (dossier qui contient GameData/, ex. le dossier d'install KSP)
          gamedata = ...   (sinon déduit : ksp_root/GameData)
          ckan_path = ...  (chemin de ckan.exe ; sinon on le cherche, sinon lien fourni)
Les variables d'environnement KSP_ROOT / KSP_GAMEDATA / CKAN_PATH priment.
"""
import os, sys, configparser, subprocess, shutil, json, zipfile, io
import urllib.request
import kspfind

CKAN_LATEST = "https://github.com/KSP-CKAN/CKAN/releases/latest"
MECHJEB_API = "https://api.github.com/repos/Genhis/KRPC.MechJeb/releases/latest"
HERE = os.path.dirname(os.path.abspath(__file__))
CKAN_IDS = ["kRPC", "MechJeb2", "ContractConfigurator"]  # mods requis, identifiants CKAN sûrs
# KRPC.MechJeb (pilotage assisté, optionnel) retiré de l'install auto : sa version CKAN
# entre en conflit avec kRPC 0.9.0 (même fichier KRPC.MechJeb.dll). À poser à la main si besoin.
CKAN_IDS_TRY = []


def load_cfg():
    cfg = configparser.ConfigParser()
    p = os.path.join(os.path.dirname(__file__), "config.ini")
    if os.path.exists(p):
        cfg.read(p, encoding="utf-8")
    for s in ("ksp",):
        if not cfg.has_section(s):
            cfg.add_section(s)
    return cfg


def val(cfg, key, env):
    if os.environ.get(env):
        return os.environ[env]
    if cfg.has_option("ksp", key):
        return cfg.get("ksp", key)
    return None


def find_gamedata(cfg):
    gd = val(cfg, "gamedata", "KSP_GAMEDATA")
    if gd:
        return gd
    root = kspfind.resolve_root(val(cfg, "ksp_root", "KSP_ROOT"))
    if root:
        return os.path.join(root, "GameData")
    return None


def find_ckan(cfg):
    p = val(cfg, "ckan_path", "CKAN_PATH")
    if p and os.path.exists(p):
        return p
    for name in ("ckan", "ckan.exe"):
        w = shutil.which(name)
        if w:
            return w
    # à côté du script ?
    for name in ("ckan.exe", "ckan"):
        cand = os.path.join(os.path.dirname(__file__), name)
        if os.path.exists(cand):
            return cand
    return None


def ckan_cmd(ckan, args):
    """Préfixe mono si besoin (ckan.exe hors Windows)."""
    if ckan.lower().endswith(".exe") and os.name != "nt":
        return ["mono", ckan] + args
    return [ckan] + args


def mod_present(gamedata, folder):
    return gamedata and os.path.isdir(os.path.join(gamedata, folder))


def check(gamedata):
    print("Vérification dans :", gamedata or "(GameData introuvable)")
    for folder, label in (("kRPC", "kRPC"), ("MechJeb2", "MechJeb2")):
        print(f"  {label:12}: {'présent ✓' if mod_present(gamedata, folder) else 'absent'}")
    dll = gamedata and os.path.exists(os.path.join(gamedata, "kRPC", "KRPC.MechJeb.dll"))
    print(f"  {'kRPC.MechJeb':12}: {'présent ✓' if dll else 'absent (optionnel)'}")
    print(f"  {'ContractConf':12}: {'présent ✓' if mod_present(gamedata, 'ContractConfigurator') else 'absent'}")
    dtk = gamedata and os.path.exists(os.path.join(gamedata, "DTKEnterprise", "DTKEnterprise.dll"))
    print(f"  {'Mod DTK':12}: {'présent ✓' if dtk else 'absent'}")
    cfg_ok = gamedata and os.path.exists(os.path.join(gamedata, "DTKContracts", "DTKEnterprise.cfg"))
    print(f"  {'Contrats DTK':12}: {'présent ✓' if cfg_ok else 'absent'}")


def all_installed(gamedata):
    if not gamedata:
        return False
    # KRPC.MechJeb est optionnel (conflit CKAN connu) : il n'entre pas dans « tout est là ».
    return (mod_present(gamedata, "kRPC") and mod_present(gamedata, "MechJeb2")
            and mod_present(gamedata, "ContractConfigurator")
            and os.path.exists(os.path.join(gamedata, "DTKContracts", "DTKEnterprise.cfg")))


def install_contracts(gamedata):
    """Écrit les 55 contrats DTK dans <GameData>/DTKContracts/ (Contract Configurator requis)."""
    try:
        subprocess.run([sys.executable, "-I", os.path.join(HERE, "contracts.py"), gamedata], check=False)
    except Exception as e:
        return False, str(e)[:120]
    p = os.path.join(gamedata, "DTKContracts", "DTKEnterprise.cfg")
    return os.path.exists(p), p


def ksp_running():
    if os.name != "nt":
        return False
    try:
        out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq KSP_x64.exe", "/NH"], stdout=subprocess.PIPE, timeout=5).stdout
        return b"KSP_x64.exe" in out
    except Exception:
        return False


def install_dtk_mod(gamedata):
    """Compile si besoin puis copie le mod natif DTK (écriture dans KSP) dans GameData."""
    mod = os.path.join(os.path.dirname(HERE), "mod")
    src = os.path.join(mod, "src", "DTKEnterprise.cs")
    folder = os.path.join(mod, "GameData", "DTKEnterprise")
    dll = os.path.join(folder, "DTKEnterprise.dll")
    if not os.path.exists(dll) or os.path.getmtime(dll) < os.path.getmtime(src):
        root = os.path.dirname(os.path.abspath(gamedata))
        managed = next((p for p in (os.path.join(root, d, "Managed") for d in ("KSP_x64_Data", "KSP_Data"))
                        if os.path.isdir(p)), None)
        if not managed:
            return False, "DLL de KSP introuvables à côté de " + gamedata
        if not shutil.which("dotnet"):
            return False, "le SDK .NET manque (https://dotnet.microsoft.com/download), puis relance"
        r = subprocess.run(["dotnet", "build", os.path.join(mod, "DTKEnterprise.csproj"), "-c", "Release",
                            "-p:KSPManaged=" + managed], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if r.returncode != 0 or not os.path.exists(dll):
            return False, "compilation échouée :\n" + r.stdout.decode("utf-8", "replace")[-1200:]
        os.utime(dll)  # une compilation « déjà à jour » garde l'ancienne date
    target = os.path.join(gamedata, "DTKEnterprise")
    copied = False
    try:
        os.makedirs(target, exist_ok=True)
        for name in ("DTKEnterprise.dll", "DTKEnterprise.version"):
            a, b = os.path.join(folder, name), os.path.join(target, name)
            if not (os.path.exists(b) and open(a, "rb").read() == open(b, "rb").read()):
                shutil.copyfile(a, b); copied = True
    except OSError as e:
        return False, "copie impossible, ferme KSP puis relance (" + str(e)[:120] + ")"
    if copied and ksp_running():
        return True, target + "\n  ! KSP est ouvert : ferme-le et relance-le, il ne charge les mods qu'au démarrage."
    return True, target


def install_mechjeb_github(gamedata):
    """Repli : récupère KRPC.MechJeb.dll depuis la dernière release GitHub -> GameData/kRPC."""
    target_dir = os.path.join(gamedata, "kRPC")
    os.makedirs(target_dir, exist_ok=True)
    try:
        req = urllib.request.Request(MECHJEB_API, headers={"User-Agent": "dtk-setup"})
        with urllib.request.urlopen(req, timeout=20) as r:
            rel = json.load(r)
    except Exception as e:
        return (False, "release GitHub illisible : " + str(e)[:80])
    assets = rel.get("assets", [])
    dll = next((a for a in assets if a["name"].lower().endswith(".dll")), None)
    zipa = next((a for a in assets if a["name"].lower().endswith(".zip")), None)
    try:
        if dll:
            urllib.request.urlretrieve(dll["browser_download_url"], os.path.join(target_dir, "KRPC.MechJeb.dll"))
            return (True, "KRPC.MechJeb.dll (" + rel.get("tag_name", "?") + ") installé dans GameData/kRPC")
        if zipa:
            req = urllib.request.Request(zipa["browser_download_url"], headers={"User-Agent": "dtk-setup"})
            with urllib.request.urlopen(req, timeout=60) as r:
                data = r.read()
            z = zipfile.ZipFile(io.BytesIO(data))
            member = next((n for n in z.namelist() if n.lower().endswith("krpc.mechjeb.dll")), None)
            if not member:
                return (False, "KRPC.MechJeb.dll introuvable dans l'archive")
            with z.open(member) as src, open(os.path.join(target_dir, "KRPC.MechJeb.dll"), "wb") as out:
                shutil.copyfileobj(src, out)
            return (True, "KRPC.MechJeb.dll (" + rel.get("tag_name", "?") + ") extrait dans GameData/kRPC")
    except Exception as e:
        return (False, "téléchargement échoué : " + str(e)[:80])
    return (False, "aucun asset .dll/.zip dans la release")


def main():
    cfg = load_cfg()
    gamedata = find_gamedata(cfg)
    if "--check" in sys.argv:
        check(gamedata); return
    if not gamedata:
        print("KSP introuvable : indique son dossier sur l'écran d'accueil de DTK (Réglages), puis relance play.bat."); return

    if os.path.isdir(gamedata):
        ok, msg = install_dtk_mod(gamedata)
        print(("✓ Mod DTK (écriture dans KSP) -> " if ok else "✗ Mod DTK : ") + msg)

    if all_installed(gamedata) and "--force" not in sys.argv:
        print("Tout est déjà en place (mods + contrats DTK). --force pour réinstaller.")
        check(gamedata); return

    ckan = find_ckan(cfg)
    if not ckan:
        print("CKAN introuvable. Installe-le (c'est LE gestionnaire de mods KSP) :")
        print("   " + CKAN_LATEST + "   (ckan-windows.exe sous Windows)")
        print("Ensuite, relance ce script, ou indique son chemin dans config.ini [ksp] ckan_path.")
        print("Le script tentera quand même d'installer kRPC.MechJeb depuis GitHub si GameData existe.")
    else:
        print("CKAN trouvé :", ckan)
        # kRPC + MechJeb2 via CKAN (identifiants sûrs)
        try:
            cmd = ckan_cmd(ckan, ["install", "--headless"] + CKAN_IDS)
            print("→", " ".join(cmd))
            subprocess.run(cmd, check=False)
        except Exception as e:
            print("CKAN a échoué sur kRPC/MechJeb2 :", str(e)[:100])
        # kRPC.MechJeb : tenter quelques identifiants CKAN, sans bloquer si absent
        for mid in CKAN_IDS_TRY:
            try:
                subprocess.run(ckan_cmd(ckan, ["install", "--headless", mid]), check=False)
            except Exception:
                pass

    # kRPC.MechJeb : repli GitHub UNIQUEMENT si CKAN est absent.
    # Avec CKAN présent, on le laisse gérer ce mod : déposer le .dll à la main dans
    # GameData/kRPC entre en conflit avec CKAN (« fichier appartenant à un autre mod »).
    if not ckan and gamedata and not os.path.exists(os.path.join(gamedata, "kRPC", "KRPC.MechJeb.dll")):
        print("CKAN absent — repli GitHub pour kRPC.MechJeb…")
        ok, msg = install_mechjeb_github(gamedata)
        print(("✓ " if ok else "✗ ") + msg)

    # Contrats DTK dans GameData (Contract Configurator posé juste au-dessus)
    ok, p = install_contracts(gamedata)
    print(("✓ Contrats DTK -> " if ok else "✗ Contrats DTK : ") + str(p))

    print("\nVérification finale :")
    check(gamedata)
    print("\nEnsuite : lance KSP, ouvre la fenêtre kRPC et clique « Start server », puis `python bridge.py serve`.")


if __name__ == "__main__":
    main()
