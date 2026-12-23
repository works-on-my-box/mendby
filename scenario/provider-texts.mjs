// Refusals as AI providers send them, for the scenario's routers and the page's tests: the
// bodies a free Google AI Studio key got over its limit for the minute and for the day, the
// one OpenRouter sends when the shared queue of a free model is full, and Google's answer
// when a model is short of capacity. Only the numbers of the Google limits are filled in.

const google = (limit, per, retry, delaySeconds) => `[{
  "error": {
    "code": 429,
    "message": "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://ai.dev/rate-limit. \\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: ${limit}, model: gemini-3-flash, description: Generate content requests per ${per} limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\\nPlease retry in ${retry}.",
    "status": "RESOURCE_EXHAUSTED",
    "details": [
      {
        "@type": "type.googleapis.com/google.rpc.Help",
        "links": [
          {
            "description": "Learn more about Gemini API quotas",
            "url": "https://aistudio.google.com/docs/rate-limits"
          }
        ]
      },
      {
        "@type": "type.googleapis.com/google.rpc.QuotaFailure",
        "violations": [
          {
            "description": "Generate content requests per ${per} limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.",
            "quotaMetric": "generativelanguage.googleapis.com/generate_content_free_tier_requests",
            "quotaId": "GenerateRequestsPer${per === "day" ? "Day" : "Minute"}PerProjectPerModel-FreeTier",
            "quotaDimensions": {
              "model": "gemini-3-flash",
              "location": "global"
            },
            "quotaValue": "${limit}"
          }
        ]
      },
      {
        "@type": "type.googleapis.com/google.rpc.RetryInfo",
        "retryDelay": "${delaySeconds}s"
      }
    ]
  }
}
]`;

// A free Google key over its requests for the minute; retryS: the seconds it names.
export const GOOGLE_MINUTE = (limit, retryS) => google(limit, "minute", `${retryS}s`, Math.floor(retryS));
export const GOOGLE_DAY = google(20, "day", "16h27m22.121918992s", 59242);
export const SHARED_QUEUE = JSON.stringify({ error: { message: "Provider returned error", code: 429, metadata: {
  raw: "google/gemma-4-31b-it:free is temporarily rate-limited upstream. Please retry shortly, or add your own provider key to use your own limits: https://openrouter.ai/workspaces/default/byok",
  provider_name: "Google AI Studio", is_byok: false, provider_error_code: "429", limit_source: "upstream_provider_shared_pool",
  remedy_hint: "Retry shortly, add your own provider key to use your own limits (https://openrouter.ai/workspaces/default/byok), or route to another provider with provider routing: https://openrouter.ai/docs/features/provider-routing." } } });
export const GOOGLE_BUSY_503 = `[{
  "error": {
    "code": 503,
    "message": "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
    "status": "UNAVAILABLE"
  }
}
]`;
// OpenRouter's answer when the key's own spending limit is used up (HTTP 402 or 403): the
// site's trial model reads it as its allowance used up for today.
export const OPENROUTER_KEY_SPENT = JSON.stringify({ error: { code: 402, message: "Key limit exceeded. Manage it using https://openrouter.ai/settings/keys" } });
// A quota refusal with neither a limit nor a time in it.
export const QUOTA = JSON.stringify([{ error: { code: 429, message: "You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://ai.google.dev/gemini-api/docs/rate-limits.", status: "RESOURCE_EXHAUSTED" } }], null, 2);

// Refusals that name no limit and no time to wait. As sent in December 2026: an invented key at
// Google, OpenAI, OpenRouter and Otari, a key whose own limit is used up at OpenRouter (the key's
// id in the addresses is left out), a model name Google or OpenRouter does not have, a request
// with no messages, and a model OpenRouter knows but serves by no provider for this request: the
// account's settings exclude it, or it takes no tools. OpenAI sends its own without a CORS header,
// so a page reads it only through a gateway that passes it on.
export const GOOGLE_BAD_KEY = JSON.stringify([{ error: { code: 400, message: "Please pass a valid API key", status: "INVALID_ARGUMENT" } }], null, 2);
export const OPENAI_BAD_KEY = JSON.stringify({ error: { message: `Incorrect API key provided: sk-proj-${"*".repeat(44)}0000. You can find your API key at https://platform.openai.com/account/api-keys.`,
  type: "invalid_request_error", code: "invalid_api_key", param: null }, status: 401 }, null, 2);
export const OPENROUTER_BAD_KEY = JSON.stringify({ error: { message: "User not found.", code: 401 } });
export const OTARI_BAD_KEY = JSON.stringify({ detail: "Invalid API key", error: { message: "Invalid API key", type: "authentication_error", detail: "Invalid API key" } });
export const OPENROUTER_KEY_LIMIT = JSON.stringify({ error: { message: "Key limit exceeded (total limit). Manage it using https://openrouter.ai/workspaces/default/keys/<key> $0.00 of $0.00 used; does not reset. Limit: Per-API key limit.",
  code: 403, metadata: { limit_source: "openrouter_key_limit", remedy_hint: "Raise or remove this API key's usage limit at https://openrouter.ai/workspaces/default/keys/<key>, or use a key without a limit.",
    scope: "key_limit", limit_usd: 0, spend_usd: 0, resets_at: null, manage_url: "https://openrouter.ai/workspaces/default/keys/<key>" } } });
export const OPENROUTER_NO_MODEL = JSON.stringify({ error: { message: "nosuch/model-1 is not a valid model ID", code: 400 } });
export const GOOGLE_NO_MODEL = JSON.stringify([{ error: { code: 404, message: "models/nosuch-1 is not found for API version v1main, or is not supported for generateContent. Call ModelService.ListModels to see the list of available models and their supported methods.",
  status: "NOT_FOUND" } }], null, 2);
export const OPENROUTER_NO_MESSAGES = JSON.stringify({ error: { message: 'Input required: specify "prompt" or "messages"', code: 400 } });
export const OPENROUTER_NO_ENDPOINT = JSON.stringify({ error: { message: "No eligible endpoint remains for this request outside provisional providers, which your account settings exclude. To change this, visit: https://openrouter.ai/settings/privacy",
  code: 404, metadata: { routing_funnel: [{ step: "Initial Endpoints", endpoint_count: 1 }], failed_routing_step: "Filter by Provisional Providers" } } });
export const OPENROUTER_NO_TOOLS = JSON.stringify({ error: { message: 'No endpoints found that support tool use. Try disabling "ping". To learn more about provider routing, visit: https://openrouter.ai/docs/guides/routing/provider-selection',
  code: 404, metadata: { routing_funnel: [{ step: "Initial Endpoints", endpoint_count: 1 }], failed_routing_step: "Filter by Tool Compatibility" } } });
// Put together from Otari's published source and its docs/api-reference.md, not received: an
// account with no funds, a key over its budget, a model with no price, a model the key may not
// use, a blocked user, and a key of its EU region sent to the US address.
const otari = (detail, code, type = "invalid_request_error") => JSON.stringify({ detail, ...code, error: { message: detail, type, detail, ...code } });
export const OTARI_NO_FUNDS = otari("Insufficient funds ($0.00) to serve this request. Add funds at https://otari.ai/billing.", { code: "insufficient_funds", billing_url: "https://otari.ai/billing" });
export const OTARI_BUDGET = otari("This API key reached its $5.00 spending limit. Raise or remove the limit in the dashboard.", { code: "budget_exceeded" }, "permission_error");
export const OTARI_NO_PRICE = otari("No pricing is configured for model 'openai/gpt-5.5', and require_pricing is on, so it cannot be billed. Default pricing is on, and its bundled price list has no entry for this model.", { code: "pricing_required" });
export const OTARI_MODEL_CLOSED = otari("Model 'openai/gpt-5.5' is not permitted for this API key.", { code: "model_not_allowed" }, "permission_error");
export const OTARI_BLOCKED = otari("The user this key belongs to is blocked", { code: "user_blocked" }, "permission_error");
export const OTARI_OTHER_REGION = otari("This API key belongs to eu.api.otari.ai. Send the request there instead.");
// Put together from what OpenAI (the type) and Anthropic (the words) document, not received: an
// account with no money left, which OpenAI answers with HTTP 429 and Anthropic with HTTP 400.
export const OPENAI_NO_QUOTA = JSON.stringify({ error: { message: "You exceeded your current quota, please check your plan and billing details.", type: "insufficient_quota", param: null, code: "insufficient_quota" } });
export const ANTHROPIC_NO_CREDIT = JSON.stringify({ error: { message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.", type: "invalid_request_error", param: null } });

// The first piece of an answer that breaks off after it: the start of a call of a tool, or of words.
const piece = (delta) => `data: ${JSON.stringify({ id: "begun", object: "chat.completion.chunk", choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] })}\n\n`;
export const BEGUN = { call: piece({ tool_calls: [{ index: 0, id: "call_begun", type: "function", function: { name: "larkspur_repairs", arguments: '{"inquiry": "Sealed' } }] }), words: piece({ content: "I will ask both" }) };

// What the scenario's failing provider sends for each mode it is asked for: an HTTP status, with
// what it is about where that is not what the status alone says.
export const REFUSED = { 400: OPENROUTER_NO_MESSAGES, 401: OPENAI_BAD_KEY, 402: OTARI_NO_FUNDS, "402-no-price": OTARI_NO_PRICE, 403: OTARI_BLOCKED, "403-key-limit": OPENROUTER_KEY_LIMIT,
  404: GOOGLE_NO_MODEL, "404-settings": OPENROUTER_NO_ENDPOINT, 421: OTARI_OTHER_REGION, 429: QUOTA };
