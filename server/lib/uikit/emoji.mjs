/**
 * server/lib/uikit/emoji.mjs
 * Emoji icons for items that come without one. Roblox draws colour emoji in TextLabels (Edit mode and in
 * game), so a word in the item's name picks a picture instead of its first letter. Every emoji here was
 * seen drawn in Studio (2026-10-07); 🪙 and 🪄 draw nothing there and are left out.
 */

const WORDS = {
  "🥚": ["egg"],
  "🔦": ["flashlight", "lamp"],
  "🔋": ["battery", "batteries", "charge"],
  "💎": ["gem", "diamond", "crystal", "jewel"],
  "🧪": ["potion", "elixir", "flask", "tonic"],
  "🗡️": ["dagger", "sword", "blade"],
  "🛡️": ["shield", "armor", "armour"],
  "🔑": ["key"],
  "🐾": ["pet", "paw"],
  "🩹": ["med", "medkit", "bandage", "heal", "first"],
  "🥽": ["vision", "goggles"],
  "⭐": ["star", "xp"],
  "❤️": ["heart", "health", "life", "hp"],
  "🎁": ["gift", "reward", "bundle", "present"],
  "👑": ["crown", "vip", "king", "queen"],
  "⚡": ["energy", "speed", "boost", "power", "stamina"],
  "🍬": ["candy", "sweet"],
  "🧲": ["magnet"],
  "🔧": ["wrench", "crowbar", "tool", "repair"],
  "💰": ["money", "cash", "gold", "coin", "coins", "bag"],
  "🏹": ["bow", "arrow", "arrows"],
  "🔥": ["fire", "torch", "flame", "lava"],
  "💧": ["water", "drop"],
  "🌙": ["moon"],
  "☁️": ["cloud"],
  "🍭": ["lollipop"],
  "🎃": ["pumpkin"],
  "👻": ["ghost", "spirit", "shadow"],
  "🐉": ["dragon"],
  "🍀": ["clover", "luck", "lucky"],
  "💀": ["skull", "toxic", "poison"],
  "🪓": ["axe"],
  "🧤": ["glove", "gloves"],
  "👟": ["shoe", "shoes", "boots", "sneaker", "sneakers"],
  "🔪": ["knife"],
  "💣": ["bomb"],
  "🧨": ["dynamite", "tnt"],
  "🎯": ["target"],
  "🍖": ["meat"],
  "🍞": ["bread"],
  "🍕": ["pizza"],
  "🌱": ["seed", "sprout", "plant", "grass"],
  "🌊": ["wave", "ocean", "sea", "storm"],
  "🌋": ["volcano", "magma"],
  "❄️": ["ice", "snow", "frost"],
  "⚙️": ["gear", "settings"],
  "📦": ["crate", "box", "package", "supplies", "chest"],
  "🏆": ["trophy", "win", "wins"],
  "🎫": ["ticket", "pass"],
  "💊": ["pill", "medicine"],
  "🍄": ["mushroom"],
  "🦴": ["bone"],
  "🐟": ["fish"],
  "🎣": ["rod", "fishing"],
  "⛏️": ["pickaxe", "pick"],
  "💍": ["ring"],
  "📜": ["scroll", "quest"],
  "🧭": ["compass", "map"],
  "🕯️": ["candle"],
  "🏮": ["lantern"],
  "🧸": ["teddy", "toy"],
  "🎈": ["balloon"],
  "🍩": ["donut"],
  "🍪": ["cookie"],
  "🧁": ["cupcake", "cake"],
  "🌟": ["light"],
};

const BY_WORD = new Map(Object.entries(WORDS).flatMap(([emoji, words]) => words.map((w) => [w, emoji])));

/** The emoji for an item called `name`, from its last word that has one ("Night Vision" is 🥽); null if none. */
export function emojiFor(name) {
  const words = String(name).toLowerCase().split(/[^a-z]+/).filter(Boolean).reverse();
  for (const w of words) {
    const hit = BY_WORD.get(w) ?? (w.endsWith("s") ? BY_WORD.get(w.slice(0, -1)) : undefined);
    if (hit) return hit;
  }
  return null;
}

/** Whether a glyph is a picture (an emoji) rather than a letter or a sign. */
export const isEmoji = (s) => /\p{Extended_Pictographic}/u.test(String(s));

// Emoji that Roblox draws on their own coloured box (the play, arrow and shuffle symbols, keycaps, enclosed letters):
// on a button face the box clashes, so buttons leave them out.
const BOXED = /(?:[#*0-9]️?⃣|[⏩-⏺▶◀⬅-⬇➡\u{1F500}-\u{1F504}\u{1F170}-\u{1F251}]️?)/gu;

/** `s` without its boxed emoji, and the ones it had. */
export function unboxed(s) {
  const found = String(s).match(BOXED) ?? [];
  return { text: String(s).replace(BOXED, "").replace(/\s{2,}/g, " ").trim(), found };
}

// Colour words in item names, each with the colour it means. They pick the nearest of a theme's own swatch colours, so
// these are never drawn: "Dirt Egg" takes whichever swatch is closest to brown.
const COLOUR_WORDS = [
  ["#E53935", ["red", "ruby", "fire", "lava", "magma", "blood"]],
  ["#FFC107", ["gold", "golden", "sun", "sand", "star", "yellow"]],
  ["#43A047", ["green", "grass", "jade", "leaf", "toxic", "forest"]],
  ["#1E88E5", ["blue", "water", "ice", "frost", "sky", "storm", "ocean"]],
  ["#8E24AA", ["purple", "galaxy", "shadow", "void", "magic", "mythic"]],
  ["#EC407A", ["pink", "candy", "rose", "love", "angel"]],
  ["#8D6E63", ["brown", "dirt", "mud", "wood", "rock"]],
  ["#F5F5F5", ["white", "cloud", "pearl", "snow", "moon", "ghost", "light"]],
  ["#212121", ["dark", "black", "night", "demon"]],
];
const COLOUR_OF = new Map(COLOUR_WORDS.flatMap(([hex, words]) => words.map((w) => [w, hex])));
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A perceptual distance between two colours ("redmean"). */
function distance(a, b) {
  const [r1, g1, b1] = rgb(a), [r2, g2, b2] = rgb(b), r = (r1 + r2) / 2;
  return Math.sqrt((2 + r / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - r) / 256) * (b1 - b2) ** 2);
}

/** The index of the swatch (hex list) nearest the colour a word of `name` means (its last such word); -1 if none. */
export function swatchFor(name, swatches) {
  const words = String(name).toLowerCase().split(/[^a-z]+/).filter(Boolean).reverse();
  const hex = words.map((w) => COLOUR_OF.get(w)).find(Boolean);
  if (!hex || !swatches.length) return -1;
  let best = 0;
  swatches.forEach((s, i) => { if (distance(s, hex) < distance(swatches[best], hex)) best = i; });
  return best;
}
