"use strict";
/*
 Prépare app/build/ressources : le Python officiel (paquet NuGet « python » de la Python Software Foundation),
 kRPC, le pont KSP et le mod compilé. Pas de PyInstaller : un python.exe signé inquiète moins les antivirus.
*/
const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PY = "3.14.11", OUT = path.join(__dirname, "ressources"), PYDIR = path.join(OUT, "python"), ROOT = path.join(__dirname, "..", "..");
const run = (c, a, o) => execFileSync(c, a, Object.assign({ stdio: "inherit" }, o));
const verifyMod = () => {
  const dir = path.join(__dirname, "mod-ksp");
  const dll = path.join(dir, "DTKEnterprise.dll");
  const manifestPath = path.join(dir, "DTKEnterprise.build.json");
  const metadataPath = path.join(dir, "DTKEnterprise.version");
  const sourcePath = path.join(ROOT, "mod", "src", "DTKEnterprise.cs");
  const projectPath = path.join(ROOT, "mod", "DTKEnterprise.csproj");
  const canonicalMetadataPath = path.join(ROOT, "mod", "GameData", "DTKEnterprise", "DTKEnterprise.version");
  for (const f of [dll, manifestPath, metadataPath, sourcePath, projectPath, canonicalMetadataPath]) {
    if (!fs.existsSync(f)) throw new Error("Mod KSP incomplet : fichier absent " + path.relative(ROOT, f) + ". Compile-le avec mod/build.ps1 avant de construire l'EXE.");
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8").replace(/^\uFEFF/, ""));
  const metadataBytes = fs.readFileSync(metadataPath);
  if (!metadataBytes.equals(fs.readFileSync(canonicalMetadataPath))) throw new Error("Les deux fichiers DTKEnterprise.version ne sont pas identiques.");
  const metadata = JSON.parse(metadataBytes.toString("utf8").replace(/^\uFEFF/, ""));
  const sourceText = fs.readFileSync(sourcePath, "utf8");
  const version = metadata.VERSION && [metadata.VERSION.MAJOR, metadata.VERSION.MINOR, metadata.VERSION.PATCH].join(".");
  const match = sourceText.match(/const\s+string\s+VERSION\s*=\s*"(\d+\.\d+\.\d+)"/);
  const dllHash = crypto.createHash("sha256").update(fs.readFileSync(dll)).digest("hex");
  const normalized = file => fs.readFileSync(file, "utf8").replace(/^\\uFEFF/, "").replace(/\\r\\n?/g, "\\n");
  const inputHash = crypto.createHash("sha256")
    .update(normalized(sourcePath)).update(Buffer.from([0]))
    .update(normalized(projectPath)).update(Buffer.from([0])).digest("hex");
  if (!match || match[1] !== version || manifest.version !== version) throw new Error("Versions C#, DTKEnterprise.version et manifeste différentes.");
  if (manifest.schema !== 1 || manifest.assembly !== "DTKEnterprise" || manifest.targetFramework !== "net472") throw new Error("Manifeste de compilation du mod invalide.");
  if (manifest.dllSha256 !== dllHash) throw new Error("DLL embarquée modifiée ou différente du dernier build : recompile avec mod/build.ps1.");
  if (manifest.inputSha256 !== inputHash) throw new Error("Le code C# ou le projet a changé depuis la compilation de la DLL : exécute mod/build.ps1.");
  console.log("Mod KSP vérifié : version " + version + ", SHA-256 " + dllHash);
};

(async () => {
  verifyMod();
  fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
  const zip = path.join(OUT, "python.zip"), tmp = path.join(OUT, "tmp");
  const r = await fetch(`https://api.nuget.org/v3-flatcontainer/python/${PY}/python.${PY}.nupkg`);
  if (!r.ok) throw new Error("python " + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const want = fs.readFileSync(path.join(__dirname, "python.sha512"), "utf8").trim(), got = crypto.createHash("sha512").update(buf).digest("hex");
  if (want !== got) throw new Error("empreinte de Python inattendue : " + got);
  fs.writeFileSync(zip, buf); fs.mkdirSync(tmp);
  if (process.platform === "win32") run(path.join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", zip, "-C", tmp]); else run("unzip", ["-q", zip, "-d", tmp]);
  fs.renameSync(path.join(tmp, "tools"), PYDIR);
  for (const d of ["include", "libs", "Scripts", "Tools", "Lib/ensurepip", "Lib/idlelib", "Lib/tkinter", "Lib/turtledemo", "Lib/test", "Lib/venv", "Lib/site-packages"]) fs.rmSync(path.join(PYDIR, d), { recursive: true, force: true });
  run(process.platform === "win32" ? "python" : "python3", ["-m", "pip", "install", "--no-deps", "--require-hashes", "--no-compile", "--only-binary=:all:", "--platform", "win_amd64", "--python-version", "3.14", "--target", path.join(PYDIR, "Lib", "site-packages"), "-r", path.join(__dirname, "python-libs.txt")]);
  fs.rmSync(tmp, { recursive: true, force: true }); fs.rmSync(zip);

  const kb = path.join(OUT, "ksp-bridge"); fs.mkdirSync(kb);
  for (const f of fs.readdirSync(path.join(ROOT, "ksp-bridge"))) if (/\.py$|^quests\.json$/.test(f)) fs.copyFileSync(path.join(ROOT, "ksp-bridge", f), path.join(kb, f));
  const mod = path.join(OUT, "mod-ksp"); fs.mkdirSync(path.join(mod, "mod"), { recursive: true }); fs.mkdirSync(path.join(mod, "contrats"));
  for (const f of ["DTKEnterprise.dll", "DTKEnterprise.version"]) fs.copyFileSync(path.join(__dirname, "mod-ksp", f), path.join(mod, "mod", f));
  fs.cpSync(path.join(ROOT, "ksp-bridge", "DTKContracts"), path.join(mod, "contrats"), { recursive: true });
  console.log("Ressources prêtes :", OUT);
})().catch(e => { console.error(e); process.exit(1); });
