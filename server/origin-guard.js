"use strict";
function isAllowedOrigin(origin, allowedOrigins) {
  if (!origin) return true; // clients natifs : Python, kRPC, scripts locaux
  return allowedOrigins instanceof Set && allowedOrigins.has(String(origin));
}
module.exports = { isAllowedOrigin };
