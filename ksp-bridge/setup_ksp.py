#!/usr/bin/env python3
"""
Installateur des mods KSP nécessaires au pont, via CKAN (le gestionnaire de mods de KSP,
qui gère versions et dépendances) : kRPC, MechJeb2 et Contract Configurator.
Le lien entre kRPC et MechJeb est livré avec kRPC depuis la 0.8 : l'ancien mod kRPC-MechJeb est à éviter.

Usage :
    python setup_ksp.py            # installe les mods
    python setup_ksp.py --check    # vérifie seulement ce qui est déjà en place

Config lue dans config.ini :
    [ksp] ksp_root = ...   (dossier qui contient GameData/, ex. le dossier d'install KSP)
          gamedata = ...   (sinon déduit : ksp_root/GameData)
          ckan_path = ...  (chemin de ckan.exe ; sinon on le cherche, sinon lien fourni)
Les variables d'environnement KSP_ROOT / KSP_GAMEDATA / CKAN_PATH priment.
"""
import os, sys, configparser, subprocess, shutil
import kspfind

CKAN_LATEST = "https://github.com/KSP-CKAN/CKAN/releases/latest"
HERE = os.path.dirname(os.path.abspath(__file__))
CKAN_IDS = ["kRPC", "MechJeb2", "ContractConfigurator"]  # mods requis, identifiants CKAN sûrs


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
    print(f"  {'ContractConf':12}: {'présent ✓' if mod_present(gamedata, 'ContractConfigurator') else 'absent'}")
    dtk = gamedata and os.path.exists(os.path.join(gamedata, "DTKEnterprise", "DTKEnterprise.dll"))
    print(f"  {'Mod DTK':12}: {'présent ✓' if dtk else 'absent'}")
    cfg_ok = gamedata and os.path.exists(os.path.join(gamedata, "DTKContracts", "DTKEnterprise.cfg"))
    print(f"  {'Contrats DTK':12}: {'présent ✓' if cfg_ok else 'absent'}")


def all_installed(gamedata):
    if not gamedata:
        return False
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
    else:
        print("CKAN trouvé :", ckan)
        # kRPC + MechJeb2 via CKAN (identifiants sûrs)
        try:
            cmd = ckan_cmd(ckan, ["install", "--headless"] + CKAN_IDS)
            print("→", " ".join(cmd))
            subprocess.run(cmd, check=False)
        except Exception as e:
            print("CKAN a échoué sur kRPC/MechJeb2 :", str(e)[:100])

    # Contrats DTK dans GameData (Contract Configurator posé juste au-dessus)
    ok, p = install_contracts(gamedata)
    print(("✓ Contrats DTK -> " if ok else "✗ Contrats DTK : ") + str(p))

    print("\nVérification finale :")
    check(gamedata)
    print("\nEnsuite : lance KSP et charge ta partie, puis `python bridge.py serve`.")


if __name__ == "__main__":
    main()
