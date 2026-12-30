"use strict";
// Comptabilité et réservations de budget DTK. Opérations synchrones : atomiques
// dans le processus Node unique utilisé par le serveur local.
const fs = require("fs");
const path = require("path");
const dir = __dirname;
const usagePath = path.join(dir, "usage.json");
const pendingPath = path.join(dir, "usage-pending.json");
const ledgerPath = path.join(dir, "usage-ledger.json");
const month = () => new Date().toISOString().slice(0, 7);
const read = (file, fallback) => {
  let raw;
  try { raw = fs.readFileSync(file, "utf8"); }
  catch (error) {
    if (error && error.code === "ENOENT") return fallback;
    throw error;
  }
  let value;
  try { value = JSON.parse(raw); }
  catch (error) { throw new Error("Fichier JSON invalide (" + path.basename(file) + ") : " + error.message); }
  if (!value || typeof value !== "object" || Array.isArray(value) !== Array.isArray(fallback)) {
    throw new Error("Structure JSON invalide (" + path.basename(file) + ")");
  }
  return value;
};
const write = (file, value) => {
  const tmp = file + "." + process.pid + "." + Math.random().toString(36).slice(2) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  fs.renameSync(tmp, file);
};
const num = v => Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0;
function usage(){ return read(usagePath, {}); }
function pending(){
  const p = read(pendingPath, {});
  const now = Date.now();
  let changed = false;
  for (const [id, item] of Object.entries(p)) {
    if (!item || now - Number(item.at || 0) > 30 * 60 * 1000) { delete p[id]; changed = true; }
  }
  if (changed) write(pendingPath, p);
  return p;
}
function spent(){ return num(usage()[month()]); }
function reserved(){ return Object.values(pending()).reduce((sum, x) => sum + num(x.amount), 0); }
function state(budget){
  const s = spent(), r = reserved(), limit = num(budget);
  const ledger = read(ledgerPath, []);
  const monthItems = ledger.filter(x => x && x.month === month() && x.status === "settled");
  const byKind = {};
  for (const item of monthItems) {
    const kind = item.kind || "api";
    byKind[kind] = (byKind[kind] || 0) + 1;
  }
  return { month: month(), spent: s, reserved: r, available: Math.max(0, limit - s - r), budget: limit, remaining: Math.max(0, limit - s - r), transactions: monthItems.length, transactionsByKind: byKind };
}
function record(item){
  const ledger = read(ledgerPath, []);
  ledger.push(Object.assign({ at:Date.now() }, item));
  write(ledgerPath, ledger.slice(-1000));
}
function reserve(amount, budget, kind){
  amount = num(amount);
  const p = pending(), u = usage(), current = num(u[month()]);
  const held = Object.values(p).reduce((sum, x) => sum + num(x.amount), 0);
  const limit = num(budget);
  if (current + held + amount > limit) return { ok:false, state:state(limit) };
  const id = "r-" + process.pid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9);
  p[id] = { amount, at:Date.now(), month:month(), kind:String(kind || "api").slice(0,40) };
  write(pendingPath, p);
  return { ok:true, id, reserved:amount, state:state(limit) };
}
function settle(id, actual){
  const p = pending(), item = p[id];
  if (!item) return false;
  delete p[id]; write(pendingPath, p);
  const u = usage(), m = item.month || month();
  u[m] = num(u[m]) + num(actual);
  write(usagePath, u);
  record({ month:m, kind:item.kind, status:"settled", amount:num(actual) });
  return true;
}
function release(id){
  const p = pending();
  if (!p[id]) return false;
  const item = p[id]; delete p[id]; write(pendingPath, p);
  record({ month:item.month || month(), kind:item.kind, status:"released", amount:0 });
  return true;
}
function add(actual){
  const u = usage(), m = month();
  u[m] = num(u[m]) + num(actual);
  write(usagePath, u);
}
function estimateAudioDurationMs(byteLength, declaredDurationMs, maxDurationMs) {
  const max = Number(maxDurationMs);
  const limit = Number.isFinite(max) && max >= 1000 ? max : 10 * 60 * 1000;
  const declared = Number(declaredDurationMs);
  if (Number.isFinite(declared) && declared > 0) {
    if (declared > limit) return { ok:false, durationMs:declared, source:"measured" };
    return { ok:true, durationMs:Math.max(1000, declared), source:"measured" };
  }
  // Compatibilité avec les anciens clients : repli approximatif pour l'audio compressé.
  const bytes = num(byteLength);
  const fallback = Math.max(1000, Math.ceil(bytes / 2000) * 1000);
  if (fallback > limit) return { ok:false, durationMs:fallback, source:"estimated" };
  return { ok:true, durationMs:fallback, source:"estimated" };
}
module.exports = { spent, reserved, state, reserve, settle, release, add, estimateAudioDurationMs };
