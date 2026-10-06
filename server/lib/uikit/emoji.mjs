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
