// Where the key in the model settings goes: to its provider, when the page knows the provider by the
// key (providerForApiKey in runtime/ui.js), else only to the address the visitor enters for it. By
// itself the runtime sends a key it does not know (a gateway's, or one of a provider with no prefix of
// its own) to the site's default router for visitors' keys, or to the address of the setup it was
// entered over: somebody else's provider. So while the form has such a key, its Provider URL holds
// what the visitor entered for that key, or nothing; and with nothing there the key is neither saved
// nor sent.
import { deleteByokProfile, loadByokStore, loadTabByokSetup, saveTabByokSetup } from "../runtime/byok.js";
import { providerForApiKey } from "../runtime/ui.js";

const WHOSE_KEY = "Enter your provider's URL first. This page does not know whose key this is, so the key was not saved and not sent anywhere.";
const ONLY_THERE = "Your browser sends your key only to the URL you enter here.";
const unknown = (key) => Boolean(key) && !providerForApiKey(key);
// Whether an address is a provider's: not empty, nor one of this site itself.
const elsewhere = (address) => {
  try {
    return new URL(address).origin !== location.origin;
  } catch {
    return false;
  }
};

export const KeyAddress = {
  // Before the runtime boots: a setup that an earlier version of this page saved with such a key and
  // no address, or one of this site, goes out of the browser: the runtime would send its key there, or
  // to the default router.
  forget() {
    const lost = ({ key, router }) => unknown(key) && !elsewhere(router);
    for (const setup of loadByokStore().profiles) if (lost(setup)) deleteByokProfile(setup.id);
    if (lost(loadTabByokSetup(null))) saveTabByokSetup(null);
  },

  // Watches the settings form in app: its fields after the runtime's own listeners on them, and a
  // press of Save and start or Save setup before the runtime's.
  watch(app) {
    const $ = (id) => app.querySelector(`#ns-${id}`);
    const text = (id) => $(id).value.trim();
    // The address in the form that the visitor gave, here or with a saved setup, and the key it is for
    // ("" when it was entered before any key: then it is for the next one).
    let given = null;
    const take = () => { given = { url: text("router"), key: text("key") }; };
    if (text("key")) take();
    // The runtime's "Uses the configured default" is not so here.
    $("router").placeholder = "https://api.example.com/v1";
    const homeless = () => unknown(text("key"))
      && !(given && given.url === text("router") && elsewhere(given.url) && (!given.key || given.key === text("key")));
    // Without https:// in front an address would be a path of this site.
    const complete = () => {
      const url = text("router");
      if (!url || /^https?:\/\//i.test(url)) return;
      $("router").value = `${/^(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/i.test(url) ? "http" : "https"}://${url}`;
      take();
    };
    app.addEventListener("input", ({ target }) => {
      if (target === $("router")) take();
      else if (homeless()) $("router").value = "";
      if (unknown(text("key")) && !text("router")) $("router-hint").textContent = ONLY_THERE;
    });
    app.addEventListener("change", ({ target }) => {
      if (target === $("router")) complete();
      if (target === $("key") && given && !given.key) given.key = text("key");
      if (target === $("profile") && text("key")) take();
    });
    // The field keeps the key of the saved setup, as dots. A key is pasted whole: in the place of that one, which the provider may have refused, and not into it.
    app.addEventListener("paste", ({ target }) => { if (target === $("key")) target.select(); });
    app.addEventListener("click", (ev) => {
      if (!ev.target.closest("#ns-apply, #ns-save-profile")) return;
      complete();
      const provider = providerForApiKey(text("key"));
      if (provider && !elsewhere(text("router"))) $("router").value = provider.router;
      if (!homeless()) return;
      ev.stopImmediatePropagation();
      $("router").value = "";
      $("profile-hint").className = "ns-hint warn";
      $("profile-hint").textContent = WHOSE_KEY;
      app.querySelector(".ns-settings-advanced").open = true;
      $("router").focus();
      $("profile-hint").scrollIntoView({ block: "nearest" });
    }, true);
  },
};
