// Which provider a pasted key is for (runtime/ui.js, providerForApiKey): the settings panel fills
// in that provider's address and model. The longest prefix wins; an older OpenAI key is known by
// the mark inside it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { providerForApiKey } from "../../runtime/ui.js";

test("each key prefix finds its provider", () => {
  // Each key is its prefix and "test": nothing here looks like a real key.
  const keys = [
    ["otk_", "Otari", "https://api.otari.ai/api/v1"],
    ["otk_v1_eu_", "Otari EU", null],
    ["AIza", "Google AI Studio", "https://generativelanguage.googleapis.com/v1beta/openai"],
    ["AQ.", "Google AI Studio", "https://generativelanguage.googleapis.com/v1beta/openai"],
    ["gsk_", "Groq", "https://api.groq.com/openai/v1"],
    ["sk-or-", "OpenRouter", "https://openrouter.ai/api/v1"],
    ["sk-proj-", "OpenAI", "https://api.openai.com/v1"],
    ["sk-svcacct-", "OpenAI", "https://api.openai.com/v1"],
    ["sk-ant-", "Anthropic", "https://api.anthropic.com/v1"],
  ];
  for (const [prefix, name, router] of keys) {
    const provider = providerForApiKey(`  ${prefix}test  `);
    assert.ok(provider, prefix);
    assert.ok(provider.name.startsWith(name), `${prefix}: ${provider.name}`);
    if (router) assert.equal(provider.router, router, prefix);
  }
  // The EU key finds the EU entry, not the general Otari one.
  assert.notEqual(providerForApiKey("otk_v1_eu_test"), providerForApiKey("otk_test"));
  // A key with no known prefix is the visitor's to place: no provider.
  for (const key of ["", "abc", "s", "sk", "SK-0123", "key-0123"]) assert.equal(providerForApiKey(key), null, key);
});

test("a pasted Google or OpenAI key starts with a model on which the three steps have been played with such a key", () => {
  for (const [key, model] of [["AIzatest", "models/gemini-3.1-flash-lite"], ["AQ.test", "models/gemini-3.1-flash-lite"], ["sk-proj-test", "gpt-6-luna"], ["sk-svcacct-test", "gpt-6-luna"]]) {
    assert.equal(providerForApiKey(key).model, model, key);
  }
});

test("an older OpenAI key, sk- with OpenAI's mark inside, finds OpenAI; any other sk- key, such as one of a visitor's own gateway, finds no provider", () => {
  // Put together from parts, so no scanner takes a line of this file for a key.
  const mark = ["T3Blbk", "FJ"].join("");
  const older = (start) => `${start}${"x".repeat(20)}${mark}${"x".repeat(20)}`;
  const provider = providerForApiKey(` ${older("sk-")} `);
  assert.equal(provider?.name, "OpenAI");
  assert.equal(provider.router, "https://api.openai.com/v1");
  for (const key of ["sk-test", `sk-${"x".repeat(48)}`, `sk-${mark}`, older("key-"), ` x${older("sk-")}`]) assert.equal(providerForApiKey(key), null, key);
  // The longer prefixes keep their providers, whatever is inside the key.
  assert.equal(providerForApiKey(older("sk-or-")).router, "https://openrouter.ai/api/v1");
});
