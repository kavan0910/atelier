import { setConsoleFunction } from "three";

/**
 * Routes three.js console output through a filter that drops one known-noisy warning:
 * "THREE.Clock: This module has been deprecated". @react-three/fiber 9.8.2 (latest at the time) still creates a
 * THREE.Clock internally; we can't change that. Remove this file once fiber switches to THREE.Timer.
 * Everything else is passed to the native console unchanged.
 */
const DROP = /^THREE\.Clock: This module has been deprecated/;

setConsoleFunction((type: string, message: string, ...params: unknown[]) => {
  if (type === "warn" && DROP.test(message)) return;
  const fn = type === "error" ? console.error : type === "warn" ? console.warn : console.log;
  fn(message, ...params);
});
