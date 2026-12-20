// Graphe des relations : rendu canvas, zoom/pan, survol, sélection, recherche,
// filtres et voisinage. Sans dépendance externe.
import { createSim, SIM_OPTS } from "./graph-sim.js";

const app = document.getElementById("graph-app");
const canvas = document.getElementById("g-canvas");
const ctx = canvas.getContext("2d");
const $ = (id) => document.getElementById(id);
const BASE = ($("g-base")?.getAttribute("href") || "/").replace(/\/$/, "");
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const TYPE_ORDER = ["page", "personne", "parti", "institution", "notion"];
const SHAPE = { page: "square", institution: "diamond" };
const COLOR_VAR = { page: "--ink", personne: "--series-1", parti: "--series-2", institution: "--ink-2", notion: "--series-3" };

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const norm = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const href = (u) => (u ? BASE + u : null);

let data, nodes, links, byId, adj, sim;
const state = {
  types: new Set(TYPE_ORDER),
  kinds: new Set(["lien", "mention", "appartenance", "relation"]),
  weak: false,
  allLabels: false,
  hover: null,
  selected: null,
  depth: 0,
  k: 1, tx: 0, ty: 0,
};
let W = 0, H = 0, dpr = 1, colors = {};
let visibleNodes = new Set(), visibleLinks = [], focus = null;

// ---------- chargement ----------
fetch(app.dataset.src)
  .then((r) => r.json())
  .then(init)
  .catch(() => { $("g-hint").textContent = "Impossible de charger le graphe."; });

function init(d) {
  data = d;
  nodes = d.nodes.map((n) => ({ ...n, vx: 0, vy: 0 }));
  byId = new Map(nodes.map((n) => [n.id, n]));
  links = d.links.map((l) => ({ ...l, a: byId.get(l.source), b: byId.get(l.target) })).filter((l) => l.a && l.b);
  adj = new Map(nodes.map((n) => [n.id, []]));
  for (const l of links) { adj.get(l.a.id).push({ n: l.b, l }); adj.get(l.b.id).push({ n: l.a, l }); }
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  sim = createSim(nodes, links.map((l) => ({ s: index.get(l.a.id), t: index.get(l.b.id), w: l.kind === "mention" ? Math.min(l.w, 6) : 3 })), { ...SIM_OPTS, alpha: 0 });

  buildFilters();
  buildList();
  readColors();
  resize();
  computeVisible();
  fit(false);

  const q = new URLSearchParams(location.search).get("n");
  if (q && byId.has(q)) {
    state.depth = 1;
    select(byId.get(q), { center: false });
    fit(false, nodes.filter((n) => visibleNodes.has(n.id)));
  }
  draw();
}

// ---------- couleurs et taille ----------
function readColors() {
  const cs = getComputedStyle(app);
  for (const t of TYPE_ORDER) colors[t] = cs.getPropertyValue(COLOR_VAR[t]).trim();
  for (const v of ["--surface", "--ink", "--ink-2", "--line", "--accent", "--bad"]) colors[v] = cs.getPropertyValue(v).trim();
}
new MutationObserver(() => { readColors(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readColors(); draw(); });

function resize() {
  const r = canvas.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  draw();
}
new ResizeObserver(() => resize()).observe(canvas);

// ---------- visibilité ----------
function linkShown(l) {
  if (!state.kinds.has(l.kind)) return false;
  if (l.kind === "mention" && !state.weak && l.w < 2) return false;
  return state.types.has(l.a.type) && state.types.has(l.b.type);
}
function computeVisible() {
  const base = links.filter(linkShown);
  let allowed = null;
  if (state.selected && state.depth > 0) {
    allowed = new Set([state.selected.id]);
    let frontier = [state.selected];
    for (let d = 0; d < state.depth; d++) {
      const next = [];
      for (const n of frontier) for (const { n: m, l } of adj.get(n.id)) {
        if (!linkShown(l) || allowed.has(m.id)) continue;
        allowed.add(m.id); next.push(m);
      }
      frontier = next;
    }
  }
  visibleNodes = new Set(nodes.filter((n) => state.types.has(n.type) && (!allowed || allowed.has(n.id))).map((n) => n.id));
  if (state.selected) visibleNodes.add(state.selected.id);
  visibleLinks = base.filter((l) => visibleNodes.has(l.a.id) && visibleNodes.has(l.b.id));
  updateFocus();
}
function updateFocus() {
  const f = state.hover || state.selected;
  if (!f) { focus = null; return; }
  focus = new Set([f.id]);
  for (const { n, l } of adj.get(f.id)) if (visibleNodes.has(n.id) && linkShown(l)) focus.add(n.id);
}

// ---------- vue ----------
const toScreen = (n) => [n.x * state.k + state.tx, n.y * state.k + state.ty];
const toWorld = (sx, sy) => [(sx - state.tx) / state.k, (sy - state.ty) / state.k];

function bounds(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of list) { x0 = Math.min(x0, n.x - n.r); y0 = Math.min(y0, n.y - n.r); x1 = Math.max(x1, n.x + n.r); y1 = Math.max(y1, n.y + n.r); }
  return { x0, y0, x1, y1 };
}
// Place occupée par le panneau : à droite sur grand écran, en bas sur mobile.
function inset() {
  const p = $("g-panel");
  if (p.hidden) return { right: 0, bottom: 0 };
  const r = p.getBoundingClientRect();
  return W < 720 ? { right: 0, bottom: r.height } : { right: r.width, bottom: 0 };
}
const panelOffset = () => inset().right;
function fit(animate = true, list = nodes.filter((n) => visibleNodes.has(n.id))) {
  if (!list.length) return;
  const b = bounds(list);
  const pad = 48, ins = inset(), usableW = W - ins.right, usableH = H - ins.bottom;
  const top = 44; // barre d'outils
  const k = Math.min(2.5, Math.min((usableW - pad * 2) / (b.x1 - b.x0 || 1), (usableH - top - pad * 1.5) / (b.y1 - b.y0 || 1)));
  const tx = usableW / 2 - ((b.x0 + b.x1) / 2) * k;
  const ty = top + (usableH - top) / 2 - ((b.y0 + b.y1) / 2) * k;
  goTo(k, tx, ty, animate);
}
function centerOn(n, animate = true) {
  const k = Math.max(state.k, 1.4);
  const ins = inset();
  goTo(k, (W - ins.right) / 2 - n.x * k, 22 + (H - ins.bottom) / 2 - n.y * k, animate);
}
let anim = null;
function goTo(k, tx, ty, animate = true) {
  if (!animate || reduceMotion) { Object.assign(state, { k, tx, ty }); draw(); return; }
  const from = { k: state.k, tx: state.tx, ty: state.ty }, t0 = performance.now(), dur = 380;
  cancelAnimationFrame(anim);
  const stepFn = (t) => {
    const p = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - p, 3);
    state.k = from.k + (k - from.k) * e; state.tx = from.tx + (tx - from.tx) * e; state.ty = from.ty + (ty - from.ty) * e;
    draw();
    if (p < 1) anim = requestAnimationFrame(stepFn);
  };
  anim = requestAnimationFrame(stepFn);
}
function zoomAt(factor, sx = (W - panelOffset()) / 2, sy = H / 2) {
  const k = Math.min(8, Math.max(0.15, state.k * factor));
  const [wx, wy] = toWorld(sx, sy);
  state.k = k; state.tx = sx - wx * k; state.ty = sy - wy * k;
  draw();
}

// ---------- dessin ----------
let raf = 0;
function draw() { if (!raf) raf = requestAnimationFrame(render); }
function render() {
  raf = 0;
  if (!nodes) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  const dim = (id) => focus && !focus.has(id);
  const f = state.hover || state.selected;

  // liens
  for (const l of visibleLinks) {
    const [x1, y1] = toScreen(l.a), [x2, y2] = toScreen(l.b);
    const touching = f && (l.a === f || l.b === f);
    const faded = focus && !touching;
    ctx.globalAlpha = faded ? 0.06 : touching ? 0.9 : l.kind === "mention" ? 0.32 : 0.55;
    ctx.strokeStyle = touching ? colors["--accent"] : l.kind === "relation" ? colors["--ink"] : colors["--ink-2"];
    ctx.lineWidth = l.kind === "relation" ? 2.4 : l.kind === "mention" ? Math.min(3, 0.6 + Math.log2(l.w) * 0.5) : 1.2;
    ctx.setLineDash(l.kind === "relation" && l.rel === "mefiance" ? [2, 4] : l.kind === "relation" && l.rel === "rupture" ? [8, 4] : l.kind === "appartenance" ? [1, 3] : []);
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  }
  ctx.setLineDash([]);

  // nœuds
  const zoomR = Math.max(0.6, Math.min(1.6, Math.sqrt(state.k)));
  for (const n of nodes) {
    if (!visibleNodes.has(n.id)) continue;
    const [x, y] = toScreen(n);
    if (x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
    const r = n.r * zoomR;
    ctx.globalAlpha = dim(n.id) ? 0.14 : 1;
    ctx.fillStyle = colors[n.type];
    ctx.strokeStyle = colors["--surface"];
    ctx.lineWidth = 2;
    shape(n.type, x, y, r);
    ctx.fill(); ctx.stroke();
    if (n === state.selected || n === state.hover) {
      ctx.strokeStyle = colors["--accent"]; ctx.lineWidth = 2.5;
      shape(n.type, x, y, r + 4); ctx.stroke();
    }
  }

  // étiquettes, par ordre de priorité, sans chevauchement
  ctx.globalAlpha = 1;
  ctx.font = "600 12px system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  ctx.textBaseline = "middle";
  const cands = nodes.filter((n) => visibleNodes.has(n.id)).map((n) => {
    const inFocus = focus && focus.has(n.id);
    let p = n.deg;
    if (inFocus) p += 1e6;
    if (n === f) p += 1e7;
    return { n, p, inFocus };
  }).sort((a, b) => b.p - a.p);
  const placed = [];
  const maxLabels = state.allLabels ? Infinity : focus ? 60 : Math.max(4, Math.round((W * H / 26000) * Math.min(2.5, state.k)));
  let count = 0;
  for (const { n, inFocus } of cands) {
    if (count >= maxLabels) break;
    if (focus && !inFocus) continue;
    const [x, y] = toScreen(n);
    if (x < -40 || y < -20 || x > W + 40 || y > H + 20) continue;
    const r = n.r * zoomR;
    const text = n.label;
    const w = ctx.measureText(text).width;
    const box = { x0: x + r + 4, y0: y - 8, x1: x + r + 6 + w, y1: y + 8 };
    if (placed.some((b) => !(box.x1 < b.x0 || box.x0 > b.x1 || box.y1 < b.y0 || box.y0 > b.y1))) continue;
    placed.push(box); count++;
    ctx.lineWidth = 3.5; ctx.strokeStyle = colors["--surface"]; ctx.lineJoin = "round";
    ctx.strokeText(text, box.x0, y);
    ctx.fillStyle = colors["--ink"];
    ctx.fillText(text, box.x0, y);
  }
}
function shape(type, x, y, r) {
  ctx.beginPath();
  if (SHAPE[type] === "square") ctx.roundRect(x - r, y - r, r * 2, r * 2, Math.min(4, r / 2));
  else if (SHAPE[type] === "diamond") { const d = r * 1.25; ctx.moveTo(x, y - d); ctx.lineTo(x + d, y); ctx.lineTo(x, y + d); ctx.lineTo(x - d, y); ctx.closePath(); }
  else ctx.arc(x, y, r, 0, Math.PI * 2);
}

// ---------- simulation (glisser un nœud) ----------
let simRaf = 0;
function runSim() {
  if (simRaf) return;
  const loop = () => {
    const a = sim.tick();
    draw();
    simRaf = a > 0.005 ? requestAnimationFrame(loop) : 0;
  };
  simRaf = requestAnimationFrame(loop);
}

// ---------- interactions ----------
function hit(sx, sy) {
  const zoomR = Math.max(0.6, Math.min(1.6, Math.sqrt(state.k)));
  let best = null, bestD = Infinity;
  for (const n of nodes) {
    if (!visibleNodes.has(n.id)) continue;
    const [x, y] = toScreen(n);
    const d = Math.hypot(x - sx, y - sy);
    const reach = Math.max(n.r * zoomR + 4, 12);
    if (d < reach && d < bestD) { best = n; bestD = d; }
  }
  return best;
}
const pointers = new Map();
let drag = null;
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (pointers.size === 2) { drag = { pinch: dist(), k: state.k }; return; }
  const n = hit(e.offsetX, e.offsetY);
  drag = { node: n, sx: e.offsetX, sy: e.offsetY, tx: state.tx, ty: state.ty, moved: false };
  if (n) { const [wx, wy] = toWorld(e.offsetX, e.offsetY); drag.dx = n.x - wx; drag.dy = n.y - wy; }
});
function dist() { const [a, b] = [...pointers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); }
function mid() { const [a, b] = [...pointers.values()]; return [(a.x + b.x) / 2, (a.y + b.y) / 2]; }
canvas.addEventListener("pointermove", (e) => {
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
  if (drag?.pinch && pointers.size === 2) {
    const [mx, my] = mid();
    zoomAt((drag.k * dist() / drag.pinch) / state.k, mx, my);
    return;
  }
  if (drag) {
    const dx = e.offsetX - drag.sx, dy = e.offsetY - drag.sy;
    if (Math.hypot(dx, dy) > 4) drag.moved = true;
    if (!drag.moved) return;
    if (drag.node) {
      const [wx, wy] = toWorld(e.offsetX, e.offsetY);
      drag.node.fx = wx + drag.dx; drag.node.fy = wy + drag.dy;
      drag.node.x = drag.node.fx; drag.node.y = drag.node.fy;
      sim.reheat(0.25); runSim();
    } else {
      state.tx = drag.tx + dx; state.ty = drag.ty + dy; draw();
    }
    hideTip();
    return;
  }
  const n = hit(e.offsetX, e.offsetY);
  canvas.style.cursor = n ? "pointer" : "grab";
  if (n !== state.hover) { state.hover = n; updateFocus(); draw(); }
  if (n) showTip(n, e.offsetX, e.offsetY); else hideTip();
});
function endPointer(e) {
  pointers.delete(e.pointerId);
  if (!drag) return;
  if (drag.pinch) { if (pointers.size < 2) drag = null; return; }
  if (drag.node) { drag.node.fx = drag.node.fy = null; }
  if (!drag.moved) {
    if (drag.node) select(drag.node, { center: W < 720 });
    else if (e.type === "pointerup") clearSelection();
  }
  drag = null;
}
canvas.addEventListener("pointerup", endPointer);
canvas.addEventListener("pointercancel", endPointer);
canvas.addEventListener("pointerleave", () => { if (!drag && state.hover) { state.hover = null; updateFocus(); hideTip(); draw(); } });
canvas.addEventListener("dblclick", (e) => {
  const n = hit(e.offsetX, e.offsetY);
  if (n?.url) location.href = href(n.url);
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0018)), e.offsetX, e.offsetY);
}, { passive: false });
canvas.addEventListener("keydown", (e) => {
  const step = 60;
  const keys = {
    ArrowLeft: () => { state.tx += step; }, ArrowRight: () => { state.tx -= step; },
    ArrowUp: () => { state.ty += step; }, ArrowDown: () => { state.ty -= step; },
    "+": () => zoomAt(1.25), "=": () => zoomAt(1.25), "-": () => zoomAt(0.8),
    f: () => fit(), Escape: () => clearSelection(),
  };
  if (keys[e.key]) { e.preventDefault(); keys[e.key](); draw(); }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement?.tagName !== "INPUT") { e.preventDefault(); $("g-q").focus(); }
});
$("g-zoom-in").onclick = () => zoomAt(1.3);
$("g-zoom-out").onclick = () => zoomAt(1 / 1.3);
$("g-fit").onclick = () => fit();

// ---------- infobulle ----------
const tip = $("g-tip");
function showTip(n, x, y) {
  const deg = adj.get(n.id).filter(({ n: m, l }) => visibleNodes.has(m.id) && linkShown(l)).length;
  tip.innerHTML = `<strong>${esc(n.label)}</strong><span>${esc(typeLabel(n.type))} · ${deg} lien${deg > 1 ? "s" : ""} visibles</span>`;
  tip.hidden = false;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = Math.min(W - tw - 8, x + 14) + "px";
  tip.style.top = Math.max(8, y - th - 10) + "px";
}
function hideTip() { tip.hidden = true; }
const typeLabel = (t) => ({ page: "Page", personne: "Personne", parti: "Parti", institution: "Institution", notion: "Notion" })[t];

// ---------- sélection et panneau ----------
function select(n, { center = true, animate = true } = {}) {
  state.selected = n;
  if (!state.types.has(n.type)) { state.types.add(n.type); syncChips(); }
  computeVisible();
  renderPanel(n);
  const url = new URL(location.href); url.searchParams.set("n", n.id); history.replaceState(null, "", url);
  if (center) centerOn(n, animate); else draw();
}
function clearSelection() {
  if (!state.selected) return;
  state.selected = null;
  $("g-panel").hidden = true;
  app.classList.remove("has-panel");
  computeVisible();
  const url = new URL(location.href); url.searchParams.delete("n"); history.replaceState(null, "", url);
  draw();
}
$("g-close").onclick = () => { clearSelection(); canvas.focus(); };

function renderPanel(n) {
  const groups = new Map();
  for (const { n: m, l } of adj.get(n.id)) {
    if (!state.kinds.has(l.kind)) continue;
    const g = groups.get(m.type) || [];
    g.push({ m, l });
    groups.set(m.type, g);
  }
  const meta = (l, m) => {
    if (l.kind === "mention") return `${l.w} mention${l.w > 1 ? "s" : ""}`;
    if (l.kind === "relation") return esc(l.label);
    if (l.kind === "appartenance") return "membre";
    return "lien entre pages";
  };
  let html = `<p class="g-type"><span class="g-swatch g-${n.type}" aria-hidden="true"></span>${esc(typeLabel(n.type))}</p>`;
  html += `<h2>${esc(n.title || n.label)}</h2>`;
  if (n.desc) html += `<p class="g-desc">${esc(n.desc)}</p>`;
  html += `<div class="g-actions">`;
  if (n.url) html += `<a class="g-open" href="${esc(href(n.url))}">${n.type === "page" ? "Ouvrir la page" : n.type === "notion" ? "Voir au glossaire" : n.type === "personne" ? "Voir la fiche" : "En savoir plus"} →</a>`;
  html += `<div class="g-depth" role="group" aria-label="Voisinage affiché">`;
  for (const [d, lab] of [[1, "Voisins"], [2, "2 niveaux"], [0, "Tout"]]) html += `<button type="button" data-depth="${d}" aria-pressed="${state.depth === d}">${lab}</button>`;
  html += `</div></div>`;

  const rel = adj.get(n.id).filter(({ l }) => l.kind === "relation");
  if (rel.length) {
    html += `<h3>Relations conflictuelles</h3><ul class="g-rels">`;
    for (const { n: m, l } of rel) html += `<li><button type="button" data-id="${esc(m.id)}">${esc(m.label)}</button> <span class="rel rel-${esc(l.rel)}">${esc(l.label)}</span><br><span class="small">${esc(l.resume)}</span> <a class="small" href="${esc(href(l.ref))}">Lire</a></li>`;
    html += `</ul>`;
  }
  for (const t of TYPE_ORDER) {
    const g = (groups.get(t) || []).filter(({ l }) => l.kind !== "relation").sort((a, b) => b.l.w - a.l.w || a.m.label.localeCompare(b.m.label));
    if (!g.length) continue;
    const title = n.type === "page" && t !== "page" ? `${data.types[t]} mentionnées` : t === "page" && n.type !== "page" ? "Pages qui en parlent" : data.types[t];
    html += `<h3>${esc(title)} <span class="small">(${g.length})</span></h3><ul class="g-neigh">`;
    for (const { m, l } of g) html += `<li><button type="button" data-id="${esc(m.id)}"><span class="g-swatch g-${m.type}" aria-hidden="true"></span>${esc(m.label)}</button><span class="small">${meta(l, m)}</span></li>`;
    html += `</ul>`;
  }
  $("g-panel-body").innerHTML = html;
  $("g-panel").hidden = false;
  $("g-panel").scrollTop = 0;
  app.classList.add("has-panel");
}
$("g-panel").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-id]");
  if (b) { select(byId.get(b.dataset.id)); return; }
  const d = e.target.closest("button[data-depth]");
  if (d) {
    state.depth = +d.dataset.depth;
    computeVisible(); renderPanel(state.selected);
    if (state.depth > 0) fit(true, nodes.filter((x) => visibleNodes.has(x.id))); else draw();
  }
});

// ---------- recherche ----------
const q = $("g-q"), results = $("g-results"), combo = q.closest(".graph-search");
let hits = [], active = -1;
q.addEventListener("input", () => {
  const s = norm(q.value.trim());
  hits = s ? nodes.filter((n) => norm(n.label).includes(s) || norm(n.title || "").includes(s))
    .sort((a, b) => (norm(a.label).startsWith(s) ? -1 : 0) - (norm(b.label).startsWith(s) ? -1 : 0) || b.deg - a.deg).slice(0, 8) : [];
  active = hits.length ? 0 : -1;
  renderResults();
});
function renderResults() {
  results.innerHTML = hits.map((n, i) => `<li role="option" id="g-opt-${i}" aria-selected="${i === active}" data-i="${i}"><span class="g-swatch g-${n.type}" aria-hidden="true"></span>${esc(n.label)} <span class="small">${esc(typeLabel(n.type))}</span></li>`).join("");
  results.hidden = !hits.length;
  combo.setAttribute("aria-expanded", String(!!hits.length));
  q.setAttribute("aria-activedescendant", active >= 0 ? `g-opt-${active}` : "");
}
q.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); active = Math.min(hits.length - 1, active + 1); renderResults(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); active = Math.max(0, active - 1); renderResults(); }
  else if (e.key === "Enter" && hits[active]) { e.preventDefault(); choose(hits[active]); }
  else if (e.key === "Escape") { q.value = ""; hits = []; renderResults(); canvas.focus(); }
});
results.addEventListener("mousedown", (e) => {
  const li = e.target.closest("li[data-i]");
  if (li) { e.preventDefault(); choose(hits[+li.dataset.i]); }
});
q.addEventListener("blur", () => setTimeout(() => { results.hidden = true; combo.setAttribute("aria-expanded", "false"); }, 120));
function choose(n) { q.value = n.label; results.hidden = true; select(n); }

// ---------- filtres ----------
$("g-filters-btn").onclick = () => {
  const p = $("g-filters"), open = p.hidden;
  p.hidden = !open; $("g-filters-btn").setAttribute("aria-expanded", String(open));
};
function buildFilters() {
  const counts = {};
  for (const n of nodes) counts[n.type] = (counts[n.type] || 0) + 1;
  $("g-types").innerHTML = TYPE_ORDER.map((t) => `<button type="button" class="g-chip" data-type="${t}" aria-pressed="true"><span class="g-swatch g-${t}" aria-hidden="true"></span>${esc(data.types[t])} <span class="small">${counts[t] || 0}</span></button>`).join("");
  const kcount = {};
  for (const l of links) kcount[l.kind] = (kcount[l.kind] || 0) + 1;
  $("g-kinds").innerHTML = Object.entries(data.kinds).map(([k, lab]) => `<label class="g-check"><input type="checkbox" data-kind="${k}" checked> <span class="g-line g-line-${k}" aria-hidden="true"></span>${esc(lab)} <span class="small">${kcount[k] || 0}</span></label>`).join("");
  $("g-types").onclick = (e) => {
    const b = e.target.closest("[data-type]"); if (!b) return;
    const t = b.dataset.type;
    if (state.types.has(t)) state.types.delete(t); else state.types.add(t);
    if (state.selected && !state.types.has(state.selected.type)) clearSelection();
    syncChips(); computeVisible(); draw();
  };
  $("g-kinds").onchange = (e) => {
    const k = e.target.dataset.kind; if (!k) return;
    if (e.target.checked) state.kinds.add(k); else state.kinds.delete(k);
    computeVisible(); if (state.selected) renderPanel(state.selected); draw();
  };
  $("g-weak").onchange = (e) => { state.weak = e.target.checked; computeVisible(); draw(); };
  $("g-labels").onchange = (e) => { state.allLabels = e.target.checked; draw(); };
  $("g-reset").onclick = () => {
    state.types = new Set(TYPE_ORDER); state.kinds = new Set(Object.keys(data.kinds)); state.weak = false; state.allLabels = false; state.depth = 0;
    document.querySelectorAll("#g-kinds input").forEach((i) => (i.checked = true));
    $("g-weak").checked = false; $("g-labels").checked = false;
    syncChips(); clearSelection(); computeVisible(); fit();
  };
}
function syncChips() {
  document.querySelectorAll("#g-types [data-type]").forEach((b) => b.setAttribute("aria-pressed", String(state.types.has(b.dataset.type))));
}

// ---------- vue en liste ----------
function buildList() {
  let html = "";
  for (const t of TYPE_ORDER) {
    const list = nodes.filter((n) => n.type === t).sort((a, b) => a.label.localeCompare(b.label, "fr"));
    html += `<h3>${esc(data.types[t])} (${list.length})</h3><ul class="g-list">`;
    for (const n of list) {
      const neigh = adj.get(n.id).slice().sort((a, b) => b.l.w - a.l.w).slice(0, 12).map(({ n: m }) => esc(m.label)).join(", ");
      const name = n.url ? `<a href="${esc(href(n.url))}">${esc(n.label)}</a>` : `<strong>${esc(n.label)}</strong>`;
      html += `<li>${name} — <button type="button" class="g-link" data-id="${esc(n.id)}">voir dans le graphe</button><br><span class="small">Lié à : ${neigh}${adj.get(n.id).length > 12 ? "…" : ""}</span></li>`;
    }
    html += `</ul>`;
  }
  $("g-list").innerHTML = html;
  $("g-list").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-id]");
    if (b) { select(byId.get(b.dataset.id)); app.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" }); }
  });
}
