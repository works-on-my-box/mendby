// Canonical JSON and SHA-256, identical in Node (20+) and in browsers.
//
// Canonical form: object keys sorted by UTF-16 code units, arrays in their own order,
// no whitespace, strings and numbers as JSON.stringify writes them. Values that JSON
// cannot carry exactly (undefined, functions, NaN, Infinity, bigint) are rejected
// instead of being silently dropped, so two parties never hash different texts
// for what looks like the same object.

export function canonicalJson(value) {
  return write(value, "$");
}

function write(value, path) {
  if (value === null) return "null";
  switch (typeof value) {
    case "string":
    case "boolean":
      return JSON.stringify(value);
    case "number":
      if (!Number.isFinite(value)) throw new TypeError(`${path}: ${value} has no JSON form`);
      return JSON.stringify(value);
    case "object":
      if (Array.isArray(value)) {
        return `[${value.map((item, i) => write(item, `${path}[${i}]`)).join(",")}]`;
      }
      return `{${Object.keys(value).sort().map((key) => {
        return `${JSON.stringify(key)}:${write(value[key], `${path}.${key}`)}`;
      }).join(",")}}`;
    default:
      throw new TypeError(`${path}: a ${typeof value} has no JSON form`);
  }
}

// Hex SHA-256 of a UTF-8 string, through WebCrypto (global in browsers and in Node).
export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
