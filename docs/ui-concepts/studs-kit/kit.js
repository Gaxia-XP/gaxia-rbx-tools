// Builds one option page from <body data-option="A|B|C">. Icons: white body, ink outline.
const INK = "#1E1B2A";
const P = {
  coin: ['M24 5a19 19 0 1 0 0 38a19 19 0 1 0 0-38Z', '<circle cx="24" cy="24" r="12" fill="none" stroke="#B9812A" stroke-width="4"/>', "#F2C14E"],
  bag: ['M15 17v-2a9 9 0 0 1 18 0v2h1.5a4.5 4.5 0 0 1 4.5 4.5v17a4.5 4.5 0 0 1-4.5 4.5h-21A4.5 4.5 0 0 1 9 38.5v-17a4.500 4.500 0 0 1 4.500-4.500Z', `<path d="M9.500 26h29M17 32h14" stroke="${INK}" stroke-width="3.400" fill="none"/>`],
  no: ['M13 6l11 11L35 6l7 7-11 11 11 11-7 7-11-11-11 11-7-7 11-11L6 13Z', ''],
  shop: ['M9 19h30l-2.600 20.500a3.500 3.500 0 0 1-3.500 3H15.100a3.500 3.500 0 0 1-3.500-3ZM15.500 19v-4.500a8.500 8.500 0 0 1 17 0V19h-4.200v-4.500a4.300 4.300 0 0 0-8.600 0V19Z', ''],
  horn: ['M5 19h9L35 7v34L14 30h-1l3 11H9L6 30H5ZM39 18a7 7 0 0 1 0 12Z', '']
};
const icon = (n, s) => `<svg width="${s}" height="${s}" viewBox="0 0 48 48"><path d="${P[n][0]}" fill="${P[n][2] || "#fff"}" stroke="${INK}" stroke-width="7" stroke-linejoin="round" paint-order="stroke"/>${P[n][1]}</svg>`;
const plate = document.body.dataset.option, C = plate === "C", B = plate === "B";
const knobs = n => `<span class="kn">${"<i></i>".repeat(n)}</span>`;
const toast = (f, ic, tx, n) => B
  ? `<div class="toast" style="--f:var(--${f})"><span class="capx">${icon(ic, 21)}</span><span>${tx}</span></div>`
  : `<div class="toast ${C ? "" : "plate bands"}" style="--f:var(--${f})">${C ? knobs(n) : ""}${icon(ic, 23)}<span class="t">${tx}</span></div>`;
document.body.classList.add(plate);
if (location.hash === "#live") document.body.classList.add("live");
document.body.innerHTML = `<div class="stage">
  <div class="band ${plate === "A" ? "bands" : ""}" style="--f:var(--orange)">${C ? knobs(60) : ""}</div>
  <div class="safe">
    <div class="rbx" style="left:8px"></div><div class="rbx" style="left:56px"></div>
    <div class="bandtx">${icon("horn", 28)}<span class="${B ? "" : "t"}">DOUBLE COINS <span class="n">10:00</span></span></div>
    <div class="coin plate">${icon("coin", 22)}<span class="t" style="font-size:16px">1,250</span></div>
    <div class="menu plate" style="left:10px;--f:var(--blue)">${icon("shop", 30)}</div><div class="nm t" style="left:4px">Shop</div>
    <div class="menu plate" style="left:72px;--f:var(--purple)">${icon("bag", 30)}</div><div class="nm t" style="left:66px">Items</div>
    <div class="stack">${toast("green", "coin", "+50 Coins", 5)}${toast("orange", "bag", "Inventory full", 7)}${toast("red", "no", "Not enough coins", 8)}</div>
  </div><div class="line"></div><div class="notch"></div><div class="home"></div>
  <div class="cap">${document.title}</div></div>`;
