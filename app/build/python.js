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

(async () => {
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
  fs.copyFileSync(path.join(ROOT, "ksp-bridge", "DTKContracts", "DTKEnterprise.cfg"), path.join(mod, "contrats", "DTKEnterprise.cfg"));
  console.log("Ressources prêtes :", OUT);
})().catch(e => { console.error(e); process.exit(1); });
