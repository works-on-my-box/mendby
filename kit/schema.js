// Checks a value against one of the kit's JSON Schemas, with no dependencies, in Node and in
// browsers. It knows the keywords those schemas use and refuses a schema with any other, so
// it never passes a value by skipping a rule. Any JSON Schema 2020-12 validator gives the
// same verdicts on these schemas.
//
//   validate(schema, value) -> [] when the value fits, else ["$.terms[0].usd: expected number", ...]

const ANNOTATIONS = new Set(["$schema", "$id", "title", "description", "$defs"]);
const KEYWORDS = new Set(["type", "const", "enum", "pattern", "minLength", "maxLength", "minimum", "required",
  "properties", "additionalProperties", "propertyNames", "items", "minItems", "oneOf", "$ref"]);

export function validate(schema, value) {
  return check(schema, value, "$", schema);
}

function typeOf(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  if (typeof value === "number") return Number.isInteger(value) ? "integer" : "number";
  return typeof value;
}

function check(schema, value, path, root) {
  for (const key of Object.keys(schema)) {
    if (!KEYWORDS.has(key) && !ANNOTATIONS.has(key)) throw new Error(`Schema keyword "${key}" is not supported here.`);
  }
  if (schema.$ref) {
    if (!schema.$ref.startsWith("#/")) throw new Error(`Only local $ref is supported: ${schema.$ref}`);
    const target = schema.$ref.slice(2).split("/").reduce((node, part) => node?.[part], root);
    if (!target) throw new Error(`No schema at ${schema.$ref}`);
    return check(target, value, path, root);
  }
  const errors = [];
  const fail = (what) => errors.push(`${path}: ${what}`);
  const type = typeOf(value);

  if (schema.type) {
    const allowed = [schema.type].flat();
    if (!allowed.includes(type) && !(type === "integer" && allowed.includes("number"))) {
      fail(`expected ${allowed.join(" or ")}, got ${type}`);
      return errors;
    }
  }
  if ("const" in schema && JSON.stringify(value) !== JSON.stringify(schema.const)) fail(`expected ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((v) => JSON.stringify(v) === JSON.stringify(value))) {
    fail(`expected one of ${schema.enum.map((v) => JSON.stringify(v)).join(", ")}`);
  }
  if (type === "string") {
    if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) fail(`"${value}" does not match ${schema.pattern}`);
    if (schema.minLength != null && [...value].length < schema.minLength) fail(`shorter than ${schema.minLength}`);
    if (schema.maxLength != null && [...value].length > schema.maxLength) fail(`longer than ${schema.maxLength}`);
  }
  if ((type === "number" || type === "integer") && schema.minimum != null && value < schema.minimum) fail(`less than ${schema.minimum}`);
  if (type === "array") {
    if (schema.minItems != null && value.length < schema.minItems) fail(`fewer than ${schema.minItems} items`);
    if (schema.items) value.forEach((item, i) => errors.push(...check(schema.items, item, `${path}[${i}]`, root)));
  }
  if (type === "object") {
    for (const key of schema.required ?? []) if (!Object.hasOwn(value, key)) fail(`"${key}" is missing`);
    for (const [key, item] of Object.entries(value)) {
      const at = `${path}.${key}`;
      if (schema.propertyNames) errors.push(...check(schema.propertyNames, key, `${at} (name)`, root));
      if (schema.properties && Object.hasOwn(schema.properties, key)) {
        errors.push(...check(schema.properties[key], item, at, root));
      } else if (schema.additionalProperties === false) {
        errors.push(`${at}: not allowed here`);
      } else if (typeof schema.additionalProperties === "object") {
        errors.push(...check(schema.additionalProperties, item, at, root));
      }
    }
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((branch) => check(branch, value, path, root));
    const passing = results.filter((r) => !r.length).length;
    if (passing > 1) fail(`matches ${passing} of the allowed forms, expected exactly one`);
    // None fits: report the closest form, the one with the fewest complaints.
    if (passing === 0) errors.push(...results.reduce((best, r) => (r.length < best.length ? r : best)));
  }
  return errors;
}
