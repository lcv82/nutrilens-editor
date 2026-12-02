// Plan licences (docs/formato-plano.md): ECDSA P-256 with SHA-256 over the raw payload bytes,
// signature in IEEE P1363 form (r || s, 64 bytes), which is what WebCrypto produces.
// Used by the plan editor (verify) and by the licence issuer (generate keys and sign).
import { decodeBase64, decodeBase64Url, encodeBase64, encodeBase64Url } from './base64url.js';

export const LICENSE_FORMAT = 'nutrilens-license';
export const MAX_LICENSE_TEXT = 120; // same limit as the app's LicensePayloadParser

const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A new key pair for [keyId]: the private key as JWK (with `kid`) and the public key as SPKI base64. */
export async function generateKeyPair(keyId) {
  const pair = await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify']);
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  privateJwk.kid = keyId;
  const spki = encodeBase64(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)));
  return { privateJwk, spki };
}

/** Reads a `.private.jwk` file. Returns `{ keyId, privateKey, publicKey, spki }` or null. */
export async function importPrivateJwk(jwk) {
  if (!jwk || jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.d || !jwk.x || !jwk.y) return null;
  if (typeof jwk.kid !== 'string' || !jwk.kid.trim()) return null;
  try {
    const { kid, key_ops, ext, ...rest } = jwk;
    const privateKey = await crypto.subtle.importKey('jwk', { ...rest, key_ops: ['sign'], ext: true }, ALGORITHM, false, ['sign']);
    const { d, ...publicJwk } = rest;
    const publicKey = await crypto.subtle.importKey('jwk', { ...publicJwk, key_ops: ['verify'], ext: true }, ALGORITHM, true, ['verify']);
    const spki = encodeBase64(new Uint8Array(await crypto.subtle.exportKey('spki', publicKey)));
    return { keyId: kid.trim(), privateKey, publicKey, spki };
  } catch {
    return null;
  }
}

/** Imports a PKCS#8 private key in standard base64 (the test key `debug-1` is kept like this). */
export async function importPkcs8(base64) {
  return crypto.subtle.importKey('pkcs8', decodeBase64(base64), ALGORITHM, false, ['sign']);
}

/** Imports an SPKI public key in standard base64, or null. */
export async function importSpki(base64) {
  const bytes = decodeBase64(base64);
  if (!bytes) return null;
  try {
    return await crypto.subtle.importKey('spki', bytes, ALGORITHM, false, ['verify']);
  } catch {
    return null;
  }
}

/** The licence payload JSON, with the fields in the documented order. */
export function licensePayloadJson({ licenseId, keyId, professionalName, professionalId, validFrom, validUntil }) {
  return JSON.stringify({
    licenseId,
    keyId,
    professionalName: professionalName.trim(),
    professionalId: professionalId.trim(),
    validFrom,
    validUntil,
  });
}

/** Problems with the licence fields before signing (keys of `strings.issuer.errors`). */
export function validateLicenseFields({ professionalName, professionalId, validFrom, validUntil }) {
  const errors = [];
  const name = (professionalName ?? '').trim();
  const id = (professionalId ?? '').trim();
  if (name.length < 1 || name.length > MAX_LICENSE_TEXT) errors.push('name');
  if (id.length < 1 || id.length > MAX_LICENSE_TEXT) errors.push('professionalId');
  if (!isIsoDate(validFrom)) errors.push('validFrom');
  if (!isIsoDate(validUntil)) errors.push('validUntil');
  if (isIsoDate(validFrom) && isIsoDate(validUntil) && validUntil < validFrom) errors.push('dateOrder');
  return errors;
}

/** Signs [payloadJson] and returns the licence file object. */
export async function signLicense(payloadJson, privateKey) {
  const bytes = new TextEncoder().encode(payloadJson);
  const signature = new Uint8Array(await crypto.subtle.sign(SIGN_ALGORITHM, privateKey, bytes));
  return { format: LICENSE_FORMAT, payload: encodeBase64Url(bytes), signature: encodeBase64Url(signature) };
}

/** Reads the text of a `.nutrilens-license` file: `{ payload, signature }` or null. */
export function parseLicenseFile(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    return null;
  }
  if (!obj || obj.format !== LICENSE_FORMAT) return null;
  if (typeof obj.payload !== 'string' || typeof obj.signature !== 'string') return null;
  if (!obj.payload || !obj.signature) return null;
  return { format: LICENSE_FORMAT, payload: obj.payload, signature: obj.signature };
}

/** The licence fields in [payload] (base64url), or null if malformed. Does not check the signature. */
export function decodeLicensePayload(payload) {
  const bytes = decodeBase64Url(payload);
  if (!bytes) return null;
  let p;
  try {
    p = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const texts = ['licenseId', 'keyId', 'professionalName', 'professionalId'];
  if (!p || texts.some((k) => typeof p[k] !== 'string' || p[k].trim().length < 1 || p[k].trim().length > MAX_LICENSE_TEXT)) {
    return null;
  }
  if (!isIsoDate(p.validFrom) || !isIsoDate(p.validUntil) || p.validUntil < p.validFrom) return null;
  return {
    licenseId: p.licenseId.trim(),
    keyId: p.keyId.trim(),
    professionalName: p.professionalName.trim(),
    professionalId: p.professionalId.trim(),
    validFrom: p.validFrom,
    validUntil: p.validUntil,
  };
}

/**
 * Checks a licence as the app does. [trustedKeys] maps keyId → SPKI base64; [today] is `YYYY-MM-DD`.
 * Returns `{ status, info }` with status `valid`, `expired`, `not-yet-valid`, `bad-signature`,
 * `unknown-key` or `corrupt`.
 */
export async function verifyLicense(license, trustedKeys, today) {
  const info = license ? decodeLicensePayload(license.payload) : null;
  if (!info) return { status: 'corrupt', info: null };
  const spki = trustedKeys[info.keyId];
  if (!spki) return { status: 'unknown-key', info };
  const key = await importSpki(spki);
  const signature = decodeBase64Url(license.signature);
  const bytes = decodeBase64Url(license.payload);
  if (!key || !signature || signature.length !== 64) return { status: 'bad-signature', info };
  let ok = false;
  try {
    ok = await crypto.subtle.verify(SIGN_ALGORITHM, key, signature, bytes);
  } catch {
    ok = false;
  }
  if (!ok) return { status: 'bad-signature', info };
  if (today < info.validFrom) return { status: 'not-yet-valid', info };
  if (today > info.validUntil) return { status: 'expired', info };
  return { status: 'valid', info };
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Today in the local time zone, `YYYY-MM-DD`. */
export function todayIso(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
