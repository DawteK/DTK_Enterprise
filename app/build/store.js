"use strict";
// Le Store refuse une version qui commence par 0 : 0.5.3 y devient 1.5.3.
const { execFileSync } = require("child_process");
const path = require("path");
const v = require("../package.json").version.split(".");
if (v[0] === "0") v[0] = "1";
execFileSync(process.execPath, [require.resolve("electron-builder/cli.js"), "--win", "appx", "--x64", "--publish", "never", "--config", "store.yml", "-c.extraMetadata.version=" + v.join(".")], { cwd: path.join(__dirname, ".."), stdio: "inherit" });
