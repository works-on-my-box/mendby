// The contrast of every text in sight, and of the placeholders, with what is behind it (WCAG AA: 4.5, or 3 for large text):
// one entry for a text, { fore, back, ratio, need, disabled, what, text }. within: only in the parts of the page this selector names.
export const textColours = (page, within = "body") => page.evaluate((parts) => {
  const parse = (c) => {
    // rgb(17, 24, 39), and color(srgb 0.1 0.2 0.3 / 0.5), as Firefox gives a colour mixed with another.
    const [, srgb, parts] = /(color\(srgb |rgba?\()([^)]+)\)/.exec(c ?? "") ?? [];
    if (!parts) return null;
    const [r, g, b, a = 1] = parts.split(/[\s,/]+/).filter(Boolean).map(Number);
    return srgb === "color(srgb " ? [r * 255, g * 255, b * 255, a] : [r, g, b, a];
  };
  const over = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
  const backOf = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor);
      if (c && c[3] > 0) layers.push(c);
      if (c && c[3] === 1) break;
    }
    return layers.reverse().reduce((bg, layer) => over(layer, bg), [255, 255, 255, 1]);
  };
  const lum = (c) => c.slice(0, 3).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
  const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
  const out = [];
  // opacity: a placeholder's own, which Firefox draws at about half.
  const add = (el, colour, text, what, opacity = 1) => {
    const cs = getComputedStyle(el);
    const back = backOf(el);
    const [r, g, b, a] = parse(colour);
    const fore = over([r, g, b, a * opacity], back);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (Number(cs.fontWeight) >= 700 && size >= 18.66);
    out.push({ fore: hex(fore), back: hex(back), ratio: Math.round(ratio(fore, back) * 100) / 100, need: large ? 3 : 4.5,
      disabled: Boolean(el.closest("button:disabled, input:disabled")), what, text: text.trim().slice(0, 40) });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!n.textContent.trim() || !el.closest(parts) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2 || getComputedStyle(el).clipPath === "inset(50%)") continue;
    add(el, getComputedStyle(el).color, n.textContent, "text");
  }
  for (const input of document.querySelectorAll("input[placeholder], textarea[placeholder]")) {
    if (input.value || !input.closest(parts) || !input.checkVisibility({ checkVisibilityCSS: true })) continue;
    const { color, opacity } = getComputedStyle(input, "::placeholder");
    add(input, color, input.placeholder, "placeholder", Number(opacity));
  }
  return out;
}, within);
