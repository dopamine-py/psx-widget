// PSX favourites widget for Scriptable (https://scriptable.app)
// Run it in the app to search and pick stocks. The widget shows them in your order.
const DEFAULT_SYMBOLS = ["OGDC", "PPL", "HUBC", "LUCK"];
const REFRESH_MINUTES = 5; // a request only; iOS decides the real timing
const LIVE_SECONDS = 60; // how often the open screen updates
// iOS may abandon a slow widget, so the widget gives up sooner than the app screen.
const PSX_TIMEOUT = config.runsInWidget ? 10 : 30; // seconds
const PSX_ATTEMPTS = config.runsInWidget ? 1 : 2;
const INDICES = ["KSE100", "KSE30", "KMI30"]; // shown across the top; small shows the first only

// Reads the quote from a dps.psx.com.pk company page. Returns null if not found.
function parseQuote(html) {
  const pick = (re) => {
    const m = html.match(re);
    return m ? m[1].trim() : null;
  };
  const price = pick(/class="quote__close">\s*Rs\.?\s*([\d,.]+)/);
  if (!price) return null;
  return {
    price,
    change: pick(/class="change__value">\s*([+\-]?[\d,.]+)/),
    percent: pick(/class="change__percent">\s*\(([^)]*)\)/),
    asOf: pick(/class="quote__date">[^<]*?As of\s*([^<]+)</),
  };
}

// A hard limit: timeoutInterval alone doesn't stop a reply that trickles in slowly.
function loadWithin(req) {
  const tooSlow = new Promise((_, reject) => Timer.schedule(PSX_TIMEOUT * 1000, false, () => reject(new Error("PSX too slow"))));
  return Promise.race([req.loadString(), tooSlow]);
}
async function fetchQuote(symbol) {
  for (let attempt = 0; attempt < PSX_ATTEMPTS; attempt++) {
    try {
      const req = new Request(`https://dps.psx.com.pk/company/${encodeURIComponent(symbol)}`);
      req.headers = { "User-Agent": "Mozilla/5.0 (iPhone)" };
      req.timeoutInterval = PSX_TIMEOUT;
      const quote = parseQuote(await loadWithin(req));
      if (quote) return { symbol, ...quote };
    } catch (e) {
      console.log(`${symbol}: ${e}`);
    }
  }
  return null;
}

// Falls back to the last saved quote when PSX can't be reached.
async function loadQuotes(symbols) {
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), "psx-widget-cache.json");
  const cache = fm.fileExists(path) ? JSON.parse(fm.readString(path)) : {};
  const quotes = await Promise.all(
    symbols.map(async (symbol) => {
      const fresh = await fetchQuote(symbol);
      if (fresh) return (cache[symbol] = fresh);
      if (cache[symbol]) return { ...cache[symbol], stale: true };
      // Newly added and PSX is slow: use the price from the saved stock list.
      const listed = readJson("psx-widget-stocks.json", []).find((x) => x.s === symbol);
      if (!listed || !listed.p) return { symbol };
      return { symbol, price: listed.p.toFixed(2), change: "", percent: `${listed.c.toFixed(2)}%`, stale: true };
    })
  );
  fm.writeString(path, JSON.stringify(cache));
  return quotes;
}

function addText(stack, text, size, color, bold) {
  const t = stack.addText(text);
  t.font = bold ? Font.semiboldSystemFont(size) : Font.systemFont(size);
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

// Compact rows (small widget, two columns) only have room for the percentage.
// Colours
const GREY = () => new Color("#9a9aa5");
const trend = (n, alpha = 1) => new Color(n > 0 ? "#30d158" : n < 0 ? "#ff453a" : "#9a9aa5", alpha);

function newWidget() {
  const widget = new ListWidget();
  const background = new LinearGradient();
  background.colors = [new Color("#1d2033"), new Color("#0b0b10")];
  background.locations = [0, 1];
  widget.backgroundGradient = background;
  widget.setPadding(11, 14, 11, 14);
  widget.refreshAfterDate = new Date(Date.now() + REFRESH_MINUTES * 60000);
  return widget;
}

// Coloured badge such as "▲ 0.95%".
function addBadge(row, percent, size) {
  const move = parseFloat(percent);
  const badge = row.addStack();
  badge.backgroundColor = trend(move, 0.18);
  badge.cornerRadius = 5;
  badge.setPadding(1, 5, 1, 5);
  const arrow = move > 0 ? "▲ " : move < 0 ? "▼ " : "";
  addText(badge, arrow + percent.replace("-", ""), size, trend(move), true);
}

// Compact rows (small widget, two columns) use plain coloured text to save room.
function addRow(parent, q, compact) {
  const size = compact ? 14 : 16;
  const row = parent.addStack();
  row.centerAlignContent();
  addText(row, q.symbol + (q.stale ? " *" : ""), size, Color.white(), true);
  row.addSpacer();
  if (!q.price) {
    addText(row, "n/a", size, GREY());
    return;
  }
  addText(row, q.price, size, Color.white());
  if (!q.percent) return;
  row.addSpacer(compact ? 4 : 8);
  if (compact) addText(row, q.percent, 11, trend(parseFloat(q.percent)), true);
  else addBadge(row, q.percent, 12);
}

// ---------- Index bar ----------

function parseIndices(html) {
  const found = {};
  const re = /topIndices__item__name">([^<]+)<\/div><div class="topIndices__item__val">([^<]+)<[\s\S]*?topIndices__item__change">(?:<i[^>]*><\/i>)?\s*([^<]*)<[\s\S]*?topIndices__item__changep">\(([^)]*)\)/g;
  for (const m of html.matchAll(re)) found[m[1].trim()] = { value: m[2].trim(), change: m[3].trim(), percent: m[4].trim() };
  return found;
}

// Tries twice, then falls back to the last saved values (marked stale).
async function loadIndices() {
  for (let attempt = 0; attempt < PSX_ATTEMPTS; attempt++) {
    try {
      const req = new Request("https://dps.psx.com.pk/indices");
      req.headers = { "User-Agent": "Mozilla/5.0 (iPhone)" };
      req.timeoutInterval = PSX_TIMEOUT;
      const indices = parseIndices(await loadWithin(req));
      if (indices.KSE100) {
        recordKse(indices.KSE100);
        writeJson("psx-widget-indices.json", indices);
        return indices;
      }
    } catch (e) {
      console.log(`indices: ${e}`);
    }
  }
  const saved = readJson("psx-widget-indices.json", {});
  for (const index of Object.values(saved)) index.stale = true;
  return saved;
}

// PSX offers no index history here, so save each new KSE100 reading to build the chart.
function recordKse({ value, change }) {
  const number = (text) => Number(text.replace(/,/g, ""));
  const history = readJson("psx-widget-kse100.json", []);
  const now = Date.now();
  // The first run starts the line at the previous close.
  if (!history.length) history.push([now - 86400000, number(value) - number(change)]);
  if (history[history.length - 1][1] !== number(value)) history.push([now, number(value)]);
  writeJson("psx-widget-kse100.json", history.slice(-1000));
}

const clockTime = () => new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

function addIndexBar(widget, indices, family) {
  const names = INDICES.filter((n) => indices[n]).slice(0, family === "small" ? 1 : 3);
  if (!names.length) {
    addText(widget, "PSX", 13, GREY(), true);
    return;
  }
  const bar = widget.addStack();
  names.forEach((name, i) => {
    if (i) bar.addSpacer(6);
    const { value, percent, stale } = indices[name];
    const card = bar.addStack();
    card.layoutVertically();
    card.backgroundColor = new Color("#ffffff", 0.08);
    card.cornerRadius = 9;
    card.setPadding(4, 8, 4, 8);
    const top = card.addStack();
    addText(top, name + (stale ? " *" : ""), 9, GREY(), true);
    top.addSpacer();
    addText(top, percent, 9, trend(parseFloat(percent)), true);
    addText(card, value.split(".")[0], 15, Color.white(), true);
  });
}

function buildWidget(quotes, family, total, indices) {
  const widget = newWidget();
  addIndexBar(widget, indices, family);
  widget.addSpacer(7);
  // Medium switches to two columns when there are more than 4 stocks.
  if (family === "medium" && quotes.length > 4) {
    const columns = widget.addStack();
    for (const half of [quotes.slice(0, 4), quotes.slice(4)]) {
      const column = columns.addStack();
      column.layoutVertically();
      column.size = new Size(154, 0);
      for (const q of half) {
        addRow(column, q, true);
        column.addSpacer(3);
      }
      if (half[0] === quotes[0]) columns.addSpacer();
    }
  } else {
    for (const q of quotes) {
      addRow(widget, q, family === "small");
      widget.addSpacer(3);
    }
  }
  widget.addSpacer();
  const latest = quotes.find((q) => q.asOf);
  // "Tue, Dec 8, 2026 3:49 PM" becomes "Dec 8, 3:49 PM"
  const psxTime = latest ? latest.asOf.replace(/^\w+, (\w+ \d+), \d+/, "$1,") : "";
  const status = (latest ? `PSX ${psxTime}` : quotes.some((q) => q.price) ? "* saved prices" : "No data from PSX") + ` · checked ${clockTime()}`;
  addText(widget, status + (quotes.length < total ? ` · ${quotes.length} of ${total}` : ""), 9, GREY());
  return widget;
}

// ---------- Chart widget (one stock) ----------

// One month of daily closes. PSX doesn't give the widget its history, so this uses Yahoo Finance.
async function fetchHistory(symbol) {
  try {
    const req = new Request(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}.KA?range=1mo&interval=1d`);
    req.headers = { "User-Agent": "Mozilla/5.0 (iPhone)" };
    req.timeoutInterval = 15;
    const result = (await req.loadJSON()).chart.result[0];
    return result.indicators.quote[0].close;
  } catch (e) {
    console.log(`${symbol} history: ${e}`);
    return [];
  }
}

function drawLine(values, width, height, move) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const low = Math.min(...values);
  const range = Math.max(...values) - low || 1;
  const points = values.map(
    (v, i) => new Point(4 + (i * (width - 8)) / (values.length - 1), height - 5 - ((v - low) / range) * (height - 10))
  );
  // Soft fill under the line, then the line, then a dot on the latest value.
  const area = new Path();
  area.addLines([new Point(4, height), ...points, new Point(width - 4, height)]);
  area.closeSubpath();
  ctx.addPath(area);
  ctx.setFillColor(trend(move, 0.18));
  ctx.fillPath();
  const line = new Path();
  line.addLines(points);
  ctx.addPath(line);
  ctx.setStrokeColor(trend(move));
  ctx.setLineWidth(2.5);
  ctx.strokePath();
  const end = points[points.length - 1];
  ctx.setFillColor(trend(move));
  ctx.fillEllipse(new Rect(end.x - 4, end.y - 4, 8, 8));
  return ctx.getImage();
}

async function buildChartWidget(symbol, family) {
  const isIndex = symbol === "KSE100";
  let quote, closes, period = "1 month";
  if (isIndex) {
    const index = (await loadIndices()).KSE100;
    const history = readJson("psx-widget-kse100.json", []);
    const last = history.length ? history[history.length - 1][1] : null;
    if (index) quote = { symbol, price: index.value, change: index.change, percent: index.percent, stale: index.stale };
    // Nothing saved yet: show the last recorded level rather than "n/a".
    else quote = last ? { symbol, price: last.toFixed(2), change: "", percent: "", stale: true } : { symbol };
    closes = history.map((point) => point[1]);
    if (history.length) period = `Since ${new Date(history[0][0]).toLocaleDateString([], { day: "numeric", month: "short" })}`;
  } else {
    [quote] = await loadQuotes([symbol]);
    closes = await fetchHistory(symbol);
  }
  // Today's point is often empty on Yahoo, so use the PSX price for it.
  if (closes.length && closes[closes.length - 1] == null && quote.price) {
    closes[closes.length - 1] = Number(quote.price.replace(/,/g, ""));
  }
  const values = closes.filter((v) => v != null);
  const small = family === "small";
  const widget = newWidget();
  const header = widget.addStack();
  header.centerAlignContent();
  addText(header, symbol + (quote.stale ? " *" : ""), 14, GREY(), true);
  header.addSpacer();
  if (quote.percent) addBadge(header, quote.percent, 12);
  addText(widget, quote.price || "n/a", small ? 22 : 28, Color.white(), true);
  widget.addSpacer(4);
  let label = "";
  if (values.length > 1) {
    const move = (values[values.length - 1] / values[0] - 1) * 100;
    const size = small ? new Size(130, 56) : new Size(320, family === "large" ? 240 : 60);
    widget.addImage(drawLine(values, size.width, size.height, move));
    label = `${period} ${move > 0 ? "+" : ""}${move.toFixed(2)}% · `;
  } else {
    addText(widget, "No chart data", 13, GREY());
  }
  widget.addSpacer();
  const status = quote.stale ? "* saved value, PSX didn't respond" : `checked ${clockTime()}`;
  addText(widget, quote.price ? label + status : "No data from PSX", 9, GREY());
  return widget;
}

// ---------- Search screen (shown when you run the script in the app) ----------

function readJson(name, fallback) {
  const fm = FileManager.local();
  const path = fm.joinPath(fm.documentsDirectory(), name);
  return fm.fileExists(path) ? JSON.parse(fm.readString(path)) : fallback;
}

function writeJson(name, value) {
  const fm = FileManager.local();
  fm.writeString(fm.joinPath(fm.documentsDirectory(), name), JSON.stringify(value));
}

// Reads every listed stock from the PSX screener table.
function parseStockList(html) {
  const stocks = [];
  for (const row of html.split("<tr>")) {
    const head = row.match(/href="\/company\/([A-Z0-9\-]+)" data-title="([^"]*)"/);
    if (!head) continue;
    const cells = [...row.matchAll(/<td[^>]*?data-order="([^"]*)"/g)].map((m) => m[1]);
    // cells: symbol, market cap, price, change %
    stocks.push({
      s: head[1],
      n: head[2].replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
      p: Number(cells[2]),
      c: Number(cells[3]),
    });
  }
  return stocks;
}

async function loadStockList() {
  try {
    const req = new Request("https://dps.psx.com.pk/screener");
    req.headers = { "User-Agent": "Mozilla/5.0 (iPhone)" };
    req.timeoutInterval = 30;
    const stocks = parseStockList(await req.loadString());
    if (stocks.length) {
      writeJson("psx-widget-stocks.json", stocks);
      return stocks;
    }
  } catch (e) {
    console.log(`stock list: ${e}`);
  }
  return readJson("psx-widget-stocks.json", []);
}

function pickerHtml(stocks, selected) {
  const data = JSON.stringify({ stocks, selected }).replace(/</g, "\\u003c");
  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>
body{margin:0;padding:0 16px 40px;background:#111113;color:#fff;font:16px -apple-system}
header{position:sticky;top:0;background:#111113;padding:16px 0 10px}
h1{margin:0 0 10px;font-size:26px}
input{box-sizing:border-box;width:100%;padding:12px;border:0;border-radius:12px;background:#2c2c2e;color:#fff;font-size:17px}
h2{margin:18px 0 4px;font-size:13px;color:#8e8e93;text-transform:uppercase}
.row{display:flex;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid #2c2c2e}
.name{flex:1;min-width:0}.name b{display:block}
.name span{display:block;font-size:12px;color:#8e8e93;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.price{text-align:right;font-size:14px}.price span{display:block;font-size:12px}
button{border:0;border-radius:10px;min-width:36px;height:34px;background:#2c2c2e;color:#fff;font-size:17px}
.add{color:#30d158}.remove{color:#ff453a}.hint{color:#8e8e93;font-size:13px;padding:8px 0}
</style></head><body>
<header><h1>PSX widget</h1><input id="q" type="search" placeholder="Search name or symbol" autocorrect="off" autocapitalize="off"></header>
<div id="indices" style="display:flex;justify-content:space-between;padding-top:6px"></div>
<div class="hint" id="status">Getting latest prices…</div>
<div id="results"></div>
<h2>In your widget</h2><div id="mine"></div>
<div class="hint">Small shows the first 4, medium 8, large 10. Changes save as you tap.</div>
<script>
const data = ${data};
var selected = data.selected;
const bySymbol = new Map(data.stocks.map(x => [x.s, x]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
function row(symbol, buttons) {
  const x = bySymbol.get(symbol) || { s: symbol, n: "" };
  const r = el("div", "row"), name = el("div", "name"), price = el("div", "price");
  name.append(el("b", "", x.s), el("span", "", x.n));
  if (x.p) {
    const pct = el("span", "", (x.c > 0 ? "+" : "") + x.c.toFixed(2) + "%");
    pct.style.color = x.c > 0 ? "#30d158" : x.c < 0 ? "#ff453a" : "#8e8e93";
    price.append(x.p.toFixed(2), pct);
  }
  r.append(name, price, ...buttons);
  return r;
}
function button(label, cls, action) {
  const b = el("button", cls, label);
  b.onclick = () => {
    action(); draw();
    // Hand the list to Scriptable straight away, in case the screen is never closed.
    location.href = "psx://save/" + encodeURIComponent(JSON.stringify(selected));
  };
  return b;
}
function draw() {
  const q = document.getElementById("q").value.trim().toLowerCase();
  const results = document.getElementById("results"), mine = document.getElementById("mine");
  results.replaceChildren(); mine.replaceChildren();
  if (q) {
    const found = data.stocks
      .filter(x => x.s.toLowerCase().includes(q) || x.n.toLowerCase().includes(q))
      .sort((a, b) => b.s.toLowerCase().startsWith(q) - a.s.toLowerCase().startsWith(q))
      .slice(0, 30);
    results.append(el("h2", "", found.length ? "Results" : "No match"));
    for (const x of found) {
      const added = selected.includes(x.s);
      results.append(row(x.s, [button(added ? "\\u2713" : "+", "add", () => { if (!added) selected.push(x.s); })]));
    }
  }
  selected.forEach((s, i) => mine.append(row(s, [
    button("\\u2191", "", () => { if (i) selected.splice(i - 1, 2, s, selected[i - 1]); }),
    button("\\u2715", "remove", () => selected.splice(i, 1)),
  ])));
  if (!selected.length) mine.append(el("div", "hint", "Nothing yet. Search above to add a stock."));
}
function update(u) {
  for (const q of u.quotes) {
    if (!q.price || q.stale) continue;
    const x = bySymbol.get(q.symbol);
    if (x) { x.p = Number(q.price.replace(/,/g, "")); x.c = parseFloat(q.percent); }
  }
  const bar = document.getElementById("indices");
  bar.replaceChildren(...u.indices.map(([name, i]) => {
    const box = el("div", "price"), pct = el("span", "", name + " " + i.percent);
    pct.style.color = parseFloat(i.percent) < 0 ? "#ff453a" : "#30d158";
    box.append(i.value, pct);
    return box;
  }));
  document.getElementById("status").textContent = "Checked " + u.time + (u.asOf ? " · PSX " + u.asOf : "");
  draw();
}
document.getElementById("q").oninput = draw;
draw();
</script></body></html>`;
}

async function pickStocks(selected) {
  const stocks = await loadStockList();
  const view = new WebView();
  view.shouldAllowRequest = (request) => {
    if (!request.url.startsWith("psx://save/")) return true;
    writeJson("psx-widget-favourites.json", JSON.parse(decodeURIComponent(request.url.slice(11))));
    return false;
  };
  await view.loadHTML(pickerHtml(stocks, selected));
  let busy = false;
  const refresh = async () => {
    if (busy) return;
    busy = true;
    try {
      const list = readJson("psx-widget-favourites.json", selected);
      const [quotes, indices] = await Promise.all([loadQuotes(list), loadIndices()]);
      const latest = quotes.find((q) => q.asOf && !q.stale);
      const data = {
        quotes,
        indices: INDICES.filter((n) => indices[n]).map((n) => [n, indices[n]]),
        time: new Date().toLocaleTimeString(),
        asOf: latest ? latest.asOf : "",
      };
      await view.evaluateJavaScript(`update(${JSON.stringify(data)})`);
    } catch (e) {
      console.log(`refresh: ${e}`);
    }
    busy = false;
  };
  const timer = new Timer();
  timer.timeInterval = LIVE_SECONDS * 1000;
  timer.repeats = true;
  timer.schedule(refresh);
  refresh();
  await view.present(true); // resolves when the screen is closed
  timer.invalidate();
}

async function main() {
  const family = config.widgetFamily || "medium";
  const typed = (args.widgetParameter || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  const saved = readJson("psx-widget-favourites.json", DEFAULT_SYMBOLS);
  // Opened in the app: show only the search screen.
  if (!config.runsInWidget) {
    await pickStocks(saved);
    Script.complete();
    return;
  }
  const limits = { small: 4, medium: 8, large: 10 };
  // Parameter "chart" graphs the KSE100; a single symbol graphs that stock.
  if (typed.length === 1) {
    const symbol = typed[0] === "CHART" ? "KSE100" : typed[0];
    Script.setWidget(await buildChartWidget(symbol, family));
    Script.complete();
    return;
  }
  const list = typed.length ? typed : saved;
  const symbols = list.slice(0, limits[family] || 4);
  const [quotes, indices] = await Promise.all([loadQuotes(symbols), loadIndices()]);
  Script.setWidget(buildWidget(quotes, family, list.length, indices));
  Script.complete();
}

await main();
