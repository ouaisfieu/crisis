import { HtmlBasePlugin } from "@11ty/eleventy";
import { buildGraph } from "./scripts/build-graph.js";

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const fmt = (n, d = 1) =>
  n === null || n === undefined ? "n.d." : Number(n).toFixed(d).replace(".", ",");

/**
 * Barres horizontales groupées (SVG statique, généré au build).
 * rows   : [{ label, values: [v1, v2?] }]
 * series : noms des séries, dans l'ordre des valeurs (2 au maximum).
 * Les couleurs suivent l'ordre fixe de la palette (série 1 = bleu, série 2 = orange).
 */
function barChart(rows, { series = [], unit = "%", max, title = "", decimals = 1, threshold } = {}) {
  const n = series.length || 1;
  const barH = 12;
  const gap = 2;
  const groupGap = 12;
  const labelW = 120;
  const valueW = 52;
  const plotW = 440;
  const top = n > 1 ? 30 : 8;
  const groupH = n * barH + (n - 1) * gap;
  const height = top + rows.length * (groupH + groupGap) + 22;
  const width = labelW + plotW + valueW;
  const vmax =
    max ?? Math.ceil(Math.max(...rows.flatMap((r) => r.values.filter((v) => v != null))) / 5) * 5;
  const x = (v) => (Math.max(0, v) / vmax) * plotW;

  let svg = `<figure class="chart"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}" class="chart-svg">`;
  if (title) svg += `<title>${esc(title)}</title>`;

  // grille recessive
  const step = [1, 2, 5, 10, 20, 25, 50, 100].find((st) => vmax / st <= 7) || vmax / 5;
  for (let v = 0; v <= vmax + 1e-9; v += step) {
    const gx = labelW + x(v);
    svg += `<line x1="${gx}" x2="${gx}" y1="${top - 4}" y2="${height - 18}" class="grid"/>`;
    svg += `<text x="${gx}" y="${height - 4}" class="axis" text-anchor="middle">${fmt(v, 0)}${unit}</text>`;
  }
  if (threshold != null) {
    const tx = labelW + x(threshold);
    svg += `<line x1="${tx}" x2="${tx}" y1="${top - 4}" y2="${height - 18}" class="threshold"/>`;
  }

  // légende
  if (n > 1) {
    let lx = labelW;
    series.forEach((s, i) => {
      svg += `<rect x="${lx}" y="6" width="12" height="12" rx="3" class="s${i + 1}"/>`;
      svg += `<text x="${lx + 18}" y="16" class="legend">${esc(s)}</text>`;
      lx += 26 + s.length * 7.2;
    });
  }

  rows.forEach((r, gi) => {
    const gy = top + gi * (groupH + groupGap);
    svg += `<text x="${labelW - 8}" y="${gy + groupH / 2 + 4}" class="label" text-anchor="end">${esc(r.label)}</text>`;
    r.values.forEach((v, si) => {
      const by = gy + si * (barH + gap);
      if (v == null) {
        svg += `<text x="${labelW + 4}" y="${by + barH - 2}" class="value muted">n.d.</text>`;
        return;
      }
      const w = Math.max(2, x(v));
      const tip = `${r.label}${series[si] ? " — " + series[si] : ""} : ${fmt(v, decimals)}${unit}`;
      // barre ancrée à la ligne de base, extrémité arrondie (4px) côté donnée
      svg += `<g class="bar"><title>${esc(tip)}</title>`;
      svg += `<path class="s${si + 1}" d="M${labelW},${by} H${labelW + w - 4} Q${labelW + w},${by} ${labelW + w},${by + 4} V${by + barH - 4} Q${labelW + w},${by + barH} ${labelW + w - 4},${by + barH} H${labelW} Z"/>`;
      svg += `<rect x="${labelW}" y="${by - 1}" width="${plotW + valueW}" height="${barH + 2}" class="hit"/>`;
      svg += `</g>`;
      svg += `<text x="${labelW + w + 6}" y="${by + barH - 2}" class="value${si > 0 ? " muted" : ""}">${fmt(v, decimals)}</text>`;
    });
  });
  svg += `</svg></figure>`;
  return svg;
}

export default function (eleventyConfig) {
  eleventyConfig.addPlugin(HtmlBasePlugin);
  eleventyConfig.addPassthroughCopy({ "src/assets": "assets" });
  eleventyConfig.addPassthroughCopy({ "src/.nojekyll": ".nojekyll" });
  // Fichier de validation Google Search Console : copié tel quel, à la racine du site.
  eleventyConfig.addPassthroughCopy("src/google*.html");
  eleventyConfig.ignores.add("src/google*.html");
  // Données ouvertes : les fichiers JSON du site sont publiés tels quels.
  for (const f of ["chronologie", "partis", "sondages", "economie", "verification", "responsabilites", "relations", "agenda"]) {
    eleventyConfig.addPassthroughCopy({ [`src/_data/${f}.json`]: `donnees/${f}.json` });
  }

  eleventyConfig.addShortcode("barres", barChart);

  // Liens de sources : [{ t: "Titre", u: "https://..." }]
  eleventyConfig.addFilter("sources", (list) => {
    if (!list || !list.length) return "";
    return (
      '<span class="src">' +
      list
        .map((s) =>
          s.u
            ? `<a href="${esc(s.u)}" rel="noopener" target="_blank">${esc(s.t)}</a>`
            : `<span>${esc(s.t)}</span>`
        )
        .join(" · ") +
      "</span>"
    );
  });

  const STATUTS = {
    confirme: ["Confirmé", "ok"],
    probable: ["Probable", "probable"],
    attribue: ["Attribué / une seule source", "attribue"],
    conteste: ["Contesté", "conteste"],
    inconnu: ["Inconnu", "inconnu"],
    hypothese: ["Hypothèse", "inconnu"],
    deduit: ["Déduit", "probable"],
  };
  eleventyConfig.addFilter("statut", (key) => {
    const [label, cls] = STATUTS[key] || [key, "inconnu"];
    return `<span class="badge badge-${cls}">${esc(label)}</span>`;
  });

  eleventyConfig.addFilter("allSources", (events) => {
    const seen = new Set();
    const out = [];
    [...events].sort((a, b) => a.iso.localeCompare(b.iso)).forEach((e) =>
      (e.sources || []).forEach((s) => {
        if (s.u && !seen.has(s.u)) {
          seen.add(s.u);
          out.push({ ...s, date: e.date });
        }
      })
    );
    return out;
  });
  // Cellule CSV (RFC 4180).
  eleventyConfig.addFilter("csv", (v) => `"${String(v ?? "").replace(/"/g, '""')}"`);
  eleventyConfig.addFilter("urls", (list) => (list || []).map((x) => x.u).filter(Boolean).join(" "));
  eleventyConfig.addFilter("isoDate", (iso) => {
    const m = String(iso).match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? `${m[1]}T12:00:00Z` : "";
  });
  // Fiches personnes : relations, déclarations et événements liés à une personne.
  const mentions = (text, alias) =>
    alias.some((a) => new RegExp(`(?<![\\p{L}])${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}])`, "u").test(text || ""));
  eleventyConfig.addFilter("personRelations", (liens, graphe, p) =>
    (liens || []).flatMap((l) => {
      const who = (name) => {
        const a = graphe.relationsAlias[name];
        if (a) return a;
        return graphe.personnes.find((x) => x.nom === name)?.id || name;
      };
      const a = who(l.a), b = who(l.b);
      if (a === p.id) return [{ ...l, autre: l.b }];
      if (b === p.id) return [{ ...l, autre: l.a }];
      return [];
    })
  );
  eleventyConfig.addFilter("personQuotes", (citations, p) =>
    (citations || []).filter((c) => c.qui === p.nom || c.qui.startsWith(p.nom + " ")));
  eleventyConfig.addFilter("quotesAbout", (citations, p) =>
    (citations || []).filter((c) => !(c.qui === p.nom || c.qui.startsWith(p.nom + " ")) && mentions(c.cible, p.alias)));
  eleventyConfig.addFilter("personEvents", (events, p) =>
    (events || []).filter((e) => mentions(`${e.titre} ${e.texte}`, p.alias)).sort((a, b) => a.iso.localeCompare(b.iso)));
  eleventyConfig.addFilter("findBy", (arr, key, val) => (arr || []).find((x) => x[key] === val));

  eleventyConfig.addFilter("num", (n, d = 1) => fmt(n, d));
  eleventyConfig.addFilter("where", (arr, key, val) => (arr || []).filter((x) => x[key] === val));
  eleventyConfig.addFilter("slug", (s) =>
    String(s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
  );

  // Graphe des relations : calculé à partir des pages rendues et des données.
  eleventyConfig.on("eleventy.after", ({ results, dir }) => {
    const r = buildGraph(results, { outDir: dir.output });
    console.log(`[graphe] ${r.nodes} nœuds, ${r.links} liens`);
  });

  return {
    dir: { input: "src", includes: "_includes", data: "_data", output: "_site" },
    pathPrefix: "/crisis/",
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
    templateFormats: ["md", "njk", "html"],
  };
}
