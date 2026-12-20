// Construit le graphe des relations du site après le build Eleventy.
// Nœuds : pages, personnes, partis, institutions, notions du glossaire.
// Liens : liens internes entre pages, mentions dans le texte des pages,
// appartenance d'une personne à un parti, relations entre acteurs.
// Sortie : _site/graphe/graph.json (positions précalculées).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createSim, seeded, SIM_OPTS } from "../src/assets/js/graph-sim.js";

const root = new URL("../", import.meta.url);
const load = (f) => JSON.parse(readFileSync(new URL(`src/_data/${f}`, root)));

const slug = (s) =>
  String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const decode = (s) =>
  s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Retire les blocs <span class="src">…</span> (listes de sources), spans imbriqués compris. */
function stripSources(html) {
  let out = "";
  let i = 0;
  for (;;) {
    const start = html.indexOf('<span class="src">', i);
    if (start < 0) return out + html.slice(i);
    out += html.slice(i, start);
    let depth = 0;
    const re = /<span\b|<\/span>/g;
    re.lastIndex = start;
    let m;
    while ((m = re.exec(html))) {
      depth += m[0] === "</span>" ? -1 : 1;
      if (depth === 0) break;
    }
    i = m ? re.lastIndex : html.length;
  }
}

/** Contenu principal d'une page, sans les listes de sources ni les scripts. */
function mainHtml(html) {
  const m = html.match(/<main[^>]*>([\s\S]*?)<\/main>/);
  return stripSources(m ? m[1] : "")
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<div class="graph-link[\s\S]*?<\/div>/g, "");
}
const textOf = (html) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ");

function glossaryTerms() {
  const src = readFileSync(new URL("src/glossaire.njk", root), "utf8");
  const out = [];
  for (const m of src.matchAll(/\["([^"]+)",\s*"((?:[^"\\]|\\.)*)"\]/g)) out.push({ term: m[1], def: m[2] });
  return out;
}

export function buildGraph(results, { pathPrefix = "/crisis/", outDir = "_site" } = {}) {
  const site = load("site.json");
  const partis = load("partis.json");
  const ent = load("graphe.json");
  const relations = load("relations.json");

  const nodes = [];
  const byId = new Map();
  const add = (n) => { if (!byId.has(n.id)) { byId.set(n.id, n); nodes.push(n); } return byId.get(n.id); };

  // Pages : celles du menu, dans l'ordre du menu
  const nav = site.nav.map((x) => x.url);
  const pages = results
    .filter((r) => r.outputPath?.endsWith(".html") && r.url && r.url !== "/graphe/" && nav.includes(r.url))
    .sort((a, b) => nav.indexOf(a.url) - nav.indexOf(b.url));
  for (const r of pages) {
    const label = site.nav.find((x) => x.url === r.url)?.label;
    const title = decode((r.content.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1]?.replace(/<[^>]+>/g, "") || label);
    const lead = decode((r.content.match(/<p class="lead">([\s\S]*?)<\/p>/) || [])[1]?.replace(/<[^>]+>/g, "") || "");
    add({ id: `p:${r.url}`, type: "page", label, title, desc: lead, url: r.url });
  }

  // Partis
  for (const p of partis) {
    add({ id: `parti:${p.id}`, type: "parti", label: p.nom, title: p.complet || p.nom,
      desc: [p.famille, p.president ? `Présidence : ${p.president}` : "", p.role].filter(Boolean).join(" · "),
      url: `/acteurs/#${p.id}`, alias: [p.nom] });
  }
  // Personnes
  for (const p of ent.personnes) {
    add({ id: `pers:${p.id}`, type: "personne", label: p.nom, title: p.nom, desc: p.role, url: `/personnes/${p.id}/`, alias: p.alias, parti: p.parti });
  }
  // Institutions
  const instAlias = new Set();
  for (const i of ent.institutions) {
    add({ id: `inst:${i.id}`, type: "institution", label: i.nom, title: i.nom, desc: i.desc, url: i.url, alias: i.alias });
    i.alias.forEach((a) => instAlias.add(a.toLowerCase()));
    instAlias.add(i.nom.toLowerCase());
  }
  // Notions du glossaire (sauf celles déjà représentées comme institution ou parti)
  for (const g of glossaryTerms()) {
    const key = g.term.toLowerCase();
    if (instAlias.has(key) || partis.some((p) => p.nom.toLowerCase() === key)) continue;
    const alias = [g.term];
    if (g.term === "Article 195") alias.push("art. 195");
    if (g.term === "Article 46") alias.push("art. 46");
    add({ id: `notion:${slug(g.term)}`, type: "notion", label: g.term, title: g.term, desc: decode(g.def), url: `/glossaire/#${slug(g.term)}`, alias });
  }

  const links = new Map();
  const link = (a, b, kind, w = 1, extra = {}) => {
    if (!byId.has(a) || !byId.has(b) || a === b) return;
    const key = [a, b].sort().join("|") + "|" + kind;
    const l = links.get(key);
    if (l) l.w += w;
    else links.set(key, { source: a, target: b, kind, w, ...extra });
  };

  // Liens internes et mentions
  const matchers = nodes.filter((n) => n.alias).map((n) => ({
    id: n.id,
    res: n.alias.map((a) => {
      const acronym = a.length <= 5 && a === a.toUpperCase();
      const flags = n.type === "notion" && !acronym ? "giu" : "gu";
      return new RegExp(`(?<![\\p{L}\\p{N}])${escRe(a)}(?![\\p{L}\\p{N}])`, flags);
    }),
  }));
  const prefix = pathPrefix.replace(/\/$/, "");
  for (const r of pages) {
    const pid = `p:${r.url}`;
    const html = mainHtml(r.content);
    for (const m of html.matchAll(/href="([^"#?]*)[^"]*"/g)) {
      let u = m[1];
      if (u.startsWith(prefix + "/")) u = u.slice(prefix.length);
      if (!u.startsWith("/")) continue;
      if (!u.endsWith("/")) u += "/";
      if (u !== r.url) link(pid, `p:${u}`, "lien");
    }
    const text = textOf(html);
    for (const mt of matchers) {
      let count = 0;
      for (const re of mt.res) count += (text.match(re) || []).length;
      if (count) link(pid, mt.id, "mention", count);
    }
  }

  // Appartenance
  for (const p of ent.personnes) if (p.parti) link(`pers:${p.id}`, `parti:${p.parti}`, "appartenance");

  // Relations entre acteurs (page Relations & médias)
  const findActor = (name) => {
    const a = ent.relationsAlias[name];
    if (a) return a.includes(":") ? a : `pers:${a}`;
    const p = ent.personnes.find((x) => x.nom === name);
    return p ? `pers:${p.id}` : null;
  };
  for (const l of relations.liens) {
    const a = findActor(l.a), b = findActor(l.b);
    if (a && b) link(a, b, "relation", 1, { rel: l.type, label: l.label, resume: l.resume, ref: `/relations/#${l.id}` });
  }

  // Degrés, rayons, mise en page déterministe
  const linkList = [...links.values()];
  const deg = new Map(nodes.map((n) => [n.id, 0]));
  for (const l of linkList) { deg.set(l.source, deg.get(l.source) + l.w); deg.set(l.target, deg.get(l.target) + l.w); }
  const kept = nodes.filter((n) => deg.get(n.id) > 0);
  const index = new Map(kept.map((n, i) => [n.id, i]));
  const rand = seeded(11);
  const sim = kept.map((n, i) => {
    const angle = i * 2.399963; // spirale de Fermat
    const rad = 12 * Math.sqrt(i + 1);
    return { x: Math.cos(angle) * rad + rand(), y: Math.sin(angle) * rad + rand(), vx: 0, vy: 0,
      r: (n.type === "page" ? 4.5 : 3.5) + Math.min(9, Math.log1p(deg.get(n.id)) * 1.55) };
  });
  const simLinks = linkList.filter((l) => index.has(l.source) && index.has(l.target))
    .map((l) => ({ s: index.get(l.source), t: index.get(l.target), w: l.kind === "mention" ? Math.min(l.w, 6) : 3 }));
  createSim(sim, simLinks, SIM_OPTS).run(500);

  const out = {
    generated: site.updatedIso,
    types: {
      page: "Pages du site", personne: "Personnes", parti: "Partis", institution: "Institutions et acteurs collectifs", notion: "Notions",
    },
    kinds: {
      lien: "Lien entre pages", mention: "Mention dans une page", appartenance: "Appartenance à un parti", relation: "Relation conflictuelle",
    },
    nodes: kept.map((n, i) => {
      const { alias, ...rest } = n;
      return { ...rest, deg: deg.get(n.id), x: Math.round(sim[i].x * 10) / 10, y: Math.round(sim[i].y * 10) / 10, r: Math.round(sim[i].r * 10) / 10 };
    }),
    links: linkList.filter((l) => index.has(l.source) && index.has(l.target)),
  };
  mkdirSync(`${outDir}/graphe`, { recursive: true });
  writeFileSync(`${outDir}/graphe/graph.json`, JSON.stringify(out));
  return { nodes: out.nodes.length, links: out.links.length };
}
