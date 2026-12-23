// Which provider a pasted key is for (runtime/ui.js, providerForApiKey): the settings panel fills
// in that provider's address and model. The longest prefix wins.
import assert from "node:assert/strict";
import { test } from "node:test";
import { providerForApiKey } from "../../runtime/ui.js";

test("each key prefix finds its provider; an older OpenAI key (sk-) finds OpenAI, and the longer sk- prefixes keep theirs", () => {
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
    ["sk-", "OpenAI", "https://api.openai.com/v1"],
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
