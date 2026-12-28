import { sameImage } from "./pixels.mjs";

/** The step of the reader that turns each ::before and ::after into an element, and what it shares with the rest of it. */

const isClear = (color) => /^rgba\(.*, 0\)$/.test(color);

/** Whether a computed style paints the box itself. */
const paints = (style) => !isClear(style.backgroundColor) || style.backgroundImage !== "none" || style.boxShadow !== "none" ||
  [["borderTopWidth", "borderTopStyle"], ["borderRightWidth", "borderRightStyle"], ["borderBottomWidth", "borderBottomStyle"], ["borderLeftWidth", "borderLeftStyle"], ["outlineWidth", "outlineStyle"]].some(([width, kind]) => Number.parseFloat(style[width]) > 0 && style[kind] !== "none");

/** Which of an element's ::before and ::after draw something. */
const drawnPseudos = (el) => ["before", "after"].filter((which) => {
  const style = getComputedStyle(el, `::${which}`);
  return !["none", "normal"].includes(style.content) && style.display !== "none" && (!/^"\s*"$/.test(style.content) || paints(style));
});

/** The files a computed value names, as Chrome loads them; not a url(#...) in the page. */
const urlsIn = (value) => [...value.matchAll(/url\("((?:\\.|[^"\\])*)"\)/g)].map(([, url]) => url.replace(/\\(.)/g, "$1")).filter((url) => !url.startsWith("#"));

/** Each animation at its end, an endless one off. */
const endAnimations = () => {
  for (const animation of document.getAnimations()) {
    if (animation.effect.getComputedTiming().endTime === Infinity) animation.cancel();
    else animation.finish();
  }
};

/** Whether something hides itself: `visibilityOf` still reads it as hidden while the element it is in is visible. */
const hidesIn = (parent, visibilityOf) => {
  const written = parent.getAttribute("style") ?? "";
  parent.style.setProperty("visibility", "visible", "important");
  const hides = visibilityOf() !== "visible";
  parent.setAttribute("style", written);
  return hides;
};

/** Calls `fn` in the page, where it can use the six functions above too. */
export const inPage = (page, fn, ...args) => page.eval(`(() => {
  const isClear = ${isClear}; const paints = ${paints}; const drawnPseudos = ${drawnPseudos}; const urlsIn = ${urlsIn}; const endAnimations = ${endAnimations}; const hidesIn = ${hidesIn};
  return (${fn})(${args.map((arg) => JSON.stringify(arg)).join(", ")});
})()`);

/**
 * In the page: marks each element whose ::before or ::after an element can stand in for, and returns those, with the
 * texts and pictures they are made of. Until endPseudos all that isn't the UI is hidden: a backdrop may move.
 */
function startPseudos(opaque, mockClasses) {
  const safe = document.querySelector(".safe") ?? document.querySelector(".stage");
  if (!safe) return [];
  const mock = `[data-screen] :is([data-mock], ${mockClasses.map((name) => `.${name}`).join(", ")})`;
  /** The strings and pictures of a computed `content`, null when it has anything else. */
  const partsOf = (content) => {
    const token = /^\s*(?:url\("(?:\\.|[^"\\])*"\)|"((?:\\.|[^"\\])*)")/;
    const parts = [];
    // What comes after a / is read aloud, not drawn.
    for (let rest = content; !/^\s*(\/|$)/.test(rest); ) {
      const next = token.exec(rest);
      if (!next) return null;
      parts.push(next[1] === undefined ? { url: urlsIn(next[0])[0] } : { text: next[1].replace(/\\(?:([\da-f]{1,6})\s?|(.))/gi, (_, code, char) => (code ? String.fromCodePoint(Number.parseInt(code, 16)) : char)) });
      rest = rest.slice(next[0].length);
    }
    return parts;
  };
  safe.dataset.screen = "";
  const found = [];
  for (const el of safe.querySelectorAll("*")) {
    if (el.closest(`${mock}, ${opaque.join(", ")}, img, br`) || (el.getClientRects().length === 0 && getComputedStyle(el).display !== "contents")) continue;
    for (const which of drawnPseudos(el)) {
      const parts = partsOf(getComputedStyle(el, `::${which}`).content);
      if (parts) found.push({ host: (el.dataset.pseudoHost ??= String(found.length)), which, parts });
    }
  }
  // An id a page can't have makes these count for more than the page's own rules.
  const strong = ":not(#\\0#\\0#\\0)";
  const sheet = document.createElement("style");
  sheet.textContent = `[data-no-before]${strong}::before, [data-no-after]${strong}::after, [data-pseudo]${strong}::before, [data-pseudo]${strong}::after { content: none !important; }`;
  const hiding = document.createElement("style");
  hiding.id = "data-only-ui";
  const rest = `body, body :not([data-screen], [data-screen] *), ${mock}, ${mock} *`;
  hiding.textContent = `:is(${rest}), :is(${rest})::before, :is(${rest})::after { visibility: hidden !important; } [data-screen] { visibility: visible !important; }
    html, body { background: transparent !important; }`;
  document.head.append(sheet, hiding);
  return found;
}

/** In the page: takes away what startPseudos put there for the time of the pictures. */
function endPseudos() {
  document.getElementById("data-only-ui")?.remove();
  for (const el of document.querySelectorAll("[data-screen], [data-pseudo-host]")) for (const name of ["screen", "pseudoHost"]) delete el.dataset[name];
}

/** In the page: takes the elements for these pseudo-elements away again. */
function takeOut(some) {
  for (const { host, which } of some) {
    const el = document.querySelector(`[data-pseudo-host="${host}"]`);
    el.querySelector(`:scope > [data-pseudo="${which}"]`).remove();
    el.removeAttribute(`data-no-${which}`);
  }
  // They come back with their animations started again.
  endAnimations();
}

/**
 * In the page: puts an element with the same styles in the place of each of these pseudo-elements. Returns the part of
 * the page that they and their parents are in, or null when any other element no longer has the box and the styles it had.
 */
async function putIn(some, styleProps) {
  const others = [...document.body.querySelectorAll("*")];
  const look = () => JSON.stringify(others.map((el) => {
    const { x, y, width, height } = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return [x, y, width, height, ...styleProps.map((prop) => style.getPropertyValue(prop))];
  }));
  const before = look();
  // Chrome lays out in steps of 1/64 px and prints six digits: 50.890625px comes as 50.8906px, and that would be read as
  // the step below. A length that isn't on a step (13.3333px) stays as it is printed.
  const exact = (value) => value.replace(/-?[\d.]+px/g, (length) => {
    const step = Math.round(Number.parseFloat(length) * 64) / 64;
    return Number(step.toPrecision(6)) === Number.parseFloat(length) ? `${step}px` : length;
  });
  // An origin is half of a size, so it can lie between two steps.
  const valueOf = (style, prop) => (prop.endsWith("-origin") ? style.getPropertyValue(prop) : exact(style.getPropertyValue(prop)));
  /** Hidden only for what it is in, it shows when that does. */
  const visibilityOf = (el, which) => {
    const { visibility } = getComputedStyle(el, `::${which}`);
    return visibility === "visible" || hidesIn(el, () => getComputedStyle(el, `::${which}`).visibility) ? visibility : "inherit";
  };
  const copies = some.map(({ host, which, parts }) => {
    const el = document.querySelector(`[data-pseudo-host="${host}"]`);
    const visibility = visibilityOf(el, which);
    const style = getComputedStyle(el, `::${which}`);
    const copy = document.createElement("span");
    copy.dataset.pseudo = which;
    copy.dataset.pseudoAnimation = style.animationName;
    // An animation would start again on the new element.
    copy.style.cssText = `${[...style].filter((prop) => !/^(content$|animation)/.test(prop)).map((prop) => `${prop}: ${prop === "visibility" ? visibility : valueOf(style, prop)} !important`).join("; ")}; animation: none !important`;
    for (const { url, text } of parts) {
      if (url === undefined) {
        copy.append(text);
        continue;
      }
      const img = new Image();
      img.src = url;
      img.dataset.pseudo = "";
      img.style.cssText = "all: unset !important";
      copy.append(img);
    }
    return { el, which, copy };
  });
  for (const { el, which, copy } of copies) {
    el[which === "before" ? "prepend" : "append"](copy);
    el.setAttribute(`data-no-${which}`, "");
  }
  await Promise.allSettled(copies.flatMap(({ copy }) => [...copy.children].map((img) => img.decode())));
  if (look() !== before) return null;
  // With room for shadows, and no more than the page: a part may be off it, or far larger.
  const boxes = copies.flatMap(({ el, copy }) => [el.getBoundingClientRect(), copy.getBoundingClientRect()]);
  const { scrollWidth, scrollHeight } = document.documentElement;
  const within = (n, most) => Math.min(Math.max(0, n), most);
  const x = within(Math.min(...boxes.map(({ left }) => left)) - 64, innerWidth - 1);
  const y = within(Math.min(...boxes.map(({ top }) => top)) - 64, innerHeight - 1);
  const right = within(Math.max(...boxes.map((box) => box.right)) + 64, Math.min(scrollWidth, 4096));
  const bottom = within(Math.max(...boxes.map((box) => box.bottom)) + 64, Math.min(scrollHeight, 4096));
  return { x, y, width: Math.max(1, right - x), height: Math.max(1, bottom - y), scale: 1 };
}

/**
 * Turns the ::before and ::after that draw into elements, so they are read as any other. One that changes how the UI
 * looks, by more than 1 of 255 somewhere, is taken back.
 * @param {{ opaque: string[], mock: string[], styleProps: string[] }} known the reader's OPAQUE, MOCK and STYLE_PROPS
 */
export async function pseudosToElements(page, { opaque, mock, styleProps }) {
  const found = await inPage(page, startPseudos, opaque, mock);
  const shoot = async (clip) => Buffer.from((await page.send("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: true })).data, "base64");
  const convert = async (some) => {
    const clip = await inPage(page, putIn, some, styleProps);
    if (clip) {
      // Both pictures now, one after the other: a page with a clock in it doesn't stay the same for long.
      const after = await shoot(clip);
      await inPage(page, takeOut, some);
      if (await sameImage(page, await shoot(clip), after)) return void (await inPage(page, putIn, some, styleProps));
    } else await inPage(page, takeOut, some);
    if (some.length === 1) return;
    const half = some.length >> 1;
    await convert(some.slice(0, half));
    await convert(some.slice(half));
  };
  if (found.length > 0) {
    await page.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    await convert(found);
    await page.send("Emulation.setDefaultBackgroundColorOverride", {});
  }
  await inPage(page, endPseudos);
}
