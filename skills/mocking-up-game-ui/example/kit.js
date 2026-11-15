// Mockup kit: icons (white body, ink outline, optional coloured outer outline) and burst stickers.
(function () {
  var INK = "#0A1030";
  function gear() {
    var pts = [], n = 8, cx = 24, cy = 24;
    for (var i = 0; i < n; i++) {
      var a = (i / n) * Math.PI * 2;
      [[-0.30, 14.5], [-0.17, 20.5], [0.17, 20.5], [0.30, 14.5]].forEach(function (p) {
        pts.push((cx + Math.cos(a + p[0]) * p[1]).toFixed(2) + " " + (cy + Math.sin(a + p[0]) * p[1]).toFixed(2));
      });
    }
    return "M" + pts.join("L") + "Z";
  }
  function line(d, w) { return '<path d="' + d + '" fill="none" stroke="' + INK + '" stroke-width="' + w + '" stroke-linecap="round" stroke-linejoin="round"/>'; }
  var ICONS = {
    shop: { body: "M9 19h30l-2.6 20.5a3.5 3.5 0 0 1-3.5 3H15.1a3.5 3.5 0 0 1-3.5-3ZM15.5 19v-4.5a8.5 8.5 0 0 1 17 0V19h-4.2v-4.5a4.3 4.3 0 0 0-8.6 0V19Z",
      detail: line("M18.5 28a5.5 5.5 0 0 0 11 0", 3.4) },
    quests: { body: "M12 9h24a3.5 3.5 0 0 1 3.5 3.5v27A3.5 3.5 0 0 1 36 43H12a3.5 3.5 0 0 1-3.5-3.5v-27A3.5 3.5 0 0 1 12 9ZM18 4.5h12a2 2 0 0 1 2 2V12H16V6.5a2 2 0 0 1 2-2Z",
      detail: line("M15.5 25.5l5 5 11-11.5", 4.4) + line("M16 37.5h16", 3.2) },
    inventory: { body: "M15 17v-2a9 9 0 0 1 18 0v2h1.5A4.5 4.5 0 0 1 39 21.5v17a4.5 4.5 0 0 1-4.5 4.5h-21A4.5 4.5 0 0 1 9 38.5v-17A4.5 4.5 0 0 1 13.5 17Z",
      detail: line("M9.5 25.5h29", 3.2) + line("M17 31h14v6.5H17Z", 3.2) + line("M20 12.5a4 4 0 0 1 8 0", 3.2) },
    gear: { body: gear(), detail: '<circle cx="24" cy="24" r="6.2" fill="' + INK + '"/>' },
    lock: { body: "M12 22h24a3 3 0 0 1 3 3v15a3 3 0 0 1-3 3H12a3 3 0 0 1-3-3V25a3 3 0 0 1 3-3ZM15 22v-6a9 9 0 0 1 18 0v6h-4.4v-6a4.6 4.6 0 0 0-9.2 0v6Z",
      detail: '<circle cx="24" cy="30.5" r="3.2" fill="' + INK + '"/>' + line("M24 32v5.5", 3.2) },
    flag: { body: "M10 5h4.6v38H10ZM14.6 8h23.4l-6.5 9 6.5 9H14.6Z", detail: "" },
    dash: { body: "M27 11l17 13-17 13v-7.5h-7v-11h7ZM4 16.5h9v3.6H4ZM1.5 22.2h11.5v3.6H1.5ZM4 27.9h9v3.6H4Z", detail: "" },
    chevrons: { body: "M7 10h9l11 14-11 14H7l11-14ZM23 10h9l11 14-11 14h-9l11-14Z", detail: "" },
    check: { body: "M8 25l6-6 7 7 13-14 6 6-19 20Z", detail: "" }
  };
  document.querySelectorAll("i[data-icon]").forEach(function (el) {
    var d = ICONS[el.dataset.icon], s = el.dataset.size || 48, o = el.dataset.outer;
    var outer = o ? '<path d="' + d.body + '" fill="' + o + '" stroke="' + o + '" stroke-width="14" stroke-linejoin="round"/>' : "";
    el.innerHTML = '<svg width="' + s + '" height="' + s + '" viewBox="-8 -8 64 64">' + outer +
      '<path d="' + d.body + '" fill="' + INK + '" stroke="' + INK + '" stroke-width="7.5" stroke-linejoin="round"/>' +
      '<path d="' + d.body + '" fill="#fff"/>' + (d.detail || "") + "</svg>";
  });
  // scalloped burst behind a nav icon
  document.querySelectorAll(".burst").forEach(function (el) {
    var n = +(el.dataset.n || 12), pts = [];
    for (var k = 0; k < n * 2; k++) {
      var a = (k * Math.PI) / n - Math.PI / 2, r = k % 2 ? 43 : 50;
      pts.push((50 + Math.cos(a) * r).toFixed(2) + "% " + (50 + Math.sin(a) * r).toFixed(2) + "%");
    }
    var clip = "polygon(" + pts.join(",") + ")";
    ["b3", "b2", "b1", "b0"].forEach(function (c) {
      var b = document.createElement("b");
      b.className = c;
      b.style.clipPath = clip;
      el.insertBefore(b, el.firstChild);
    });
  });
})();
