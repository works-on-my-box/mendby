// The page's own Trusted Types policy, "site-page", for the HTML this site's code writes into
// its pages (innerHTML and insertAdjacentHTML). The pages' Content-Security-Policy (_headers)
// requires Trusted Types for every such write and allows two policies: this one and the
// runtime's own, "agentify-website" (runtime/trusted-types.js).
//
// The policy returns each string unchanged. That is safe because every value the page puts in
// its HTML goes through its esc() first, or is a fixed text of the page; text from a model, a
// partner or the city's data never goes in as HTML. Keep it that way when changing a template.

let policy;

// HTML the page built, as the browser accepts it for innerHTML and insertAdjacentHTML: a
// TrustedHTML where the browser has Trusted Types, else the string.
export function trustedHtml(html) {
  if (policy === undefined) {
    policy = null;
    try {
      policy = globalThis.trustedTypes?.createPolicy("site-page", { createHTML: (text) => text }) ?? null;
    } catch {
      // The page's policy does not allow this name; the browser reports that itself.
    }
  }
  return policy ? policy.createHTML(String(html)) : String(html);
}
