// A party's signature on what it states: Ed25519, through WebCrypto, the same in Node (20+), on
// Cloudflare and in browsers. The party signs the exact text of its statement (JSON) and gives
// the two together, { statement, sig }: whoever checks it needs the text, the signature and the
// party's public key from /.well-known/accord-party.json, and no rule for writing JSON.
//
// key: the party's private key, private/key.json: a JWK { kty: "OKP", crv: "Ed25519", x, d }.

const ED = "Ed25519";
const imported = new Map(); // d -> CryptoKey: a function imports its key once

export async function signStatement(statement, key) {
  if (!imported.has(key.d)) {
    const importing = globalThis.crypto.subtle.importKey("jwk", { kty: "OKP", crv: ED, x: key.x, d: key.d }, ED, false, ["sign"]);
    // A failed import is not kept: the next request tries again.
    importing.catch(() => imported.delete(key.d));
    imported.set(key.d, importing);
  }
  const text = JSON.stringify(statement);
  const sig = await globalThis.crypto.subtle.sign(ED, await imported.get(key.d), new TextEncoder().encode(text));
  return { statement: text, sig: btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") };
}

// 64 bytes in base64url: 86 characters, the last one with no spare bits set.
const SIG = /^[A-Za-z0-9_-]{85}[AQgw]$/;

// Whether one of the public keys made the signature of { statement, sig }: the check of
// accord/signed.js, which a party's build does not hold, for a statement of another party.
export async function madeBy({ statement, sig }, keys) {
  if (!SIG.test(sig)) return false;
  const bytes = Uint8Array.from(atob(sig.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  for (const key of keys) {
    try {
      const known = await globalThis.crypto.subtle.importKey("jwk", publicKey(key), ED, false, ["verify"]);
      if (await globalThis.crypto.subtle.verify(ED, known, bytes, new TextEncoder().encode(statement))) return true;
    } catch {
      // not a key of this kind: the next one
    }
  }
  return false;
}

export const MAX_STATEMENT = 1024; // characters; eight times need fewer than 500

// The statement of { statement, sig } as an object when the party it names is a known one and one of
// that party's keys signed it; null for anything else, however malformed. known: { "<id>": its public
// keys }. What the statement says is for the reader to look at.
export async function readFrom(signed, known) {
  if (!hasOnly(signed, ["sig", "statement"]) || typeof signed.sig !== "string"
    || typeof signed.statement !== "string" || signed.statement.length > MAX_STATEMENT) return null;
  let said;
  try {
    said = JSON.parse(signed.statement);
  } catch {
    return null;
  }
  const named = Boolean(said) && typeof said.party === "string" && Object.hasOwn(known, said.party);
  return named && await madeBy(signed, known[said.party]) ? said : null;
}

// An object with exactly these fields, named in alphabetical order.
export function hasOnly(value, fields) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join() === fields.join();
}

// The public half of a private key, as the party file lists it.
export const publicKey = (key) => ({ kty: "OKP", crv: ED, x: key.x });

// A new key pair, as private/key.json holds it.
export async function newKey() {
  const pair = await globalThis.crypto.subtle.generateKey(ED, true, ["sign", "verify"]);
  const { x, d } = await globalThis.crypto.subtle.exportKey("jwk", pair.privateKey);
  return { kty: "OKP", crv: ED, x, d };
}
