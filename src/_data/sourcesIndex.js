// Index de toutes les sources citées sur le site (données et pages), par média et par langue.
// Calculé au build en parcourant src/ : liens {t, u} des données et liens <a href> / [texte](url) des pages.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const SRC = new URL("../", import.meta.url).pathname;

// domaine → [nom, langue, catégorie]
const MEDIAS = {
  "rtbf.be": ["RTBF", "fr", "presse"], "lalibre.be": ["La Libre", "fr", "presse"], "lavenir.net": ["L'Avenir", "fr", "presse"],
  "dhnet.be": ["DH", "fr", "presse"], "parismatch.be": ["Paris Match Belgique", "fr", "presse"], "fr.businessam.be": ["Business AM", "fr", "presse"],
  "bx1.be": ["BX1", "fr", "presse"], "21news.be": ["21News", "fr", "presse"], "levif.be": ["Le Vif", "fr", "presse"], "trends.levif.be": ["Trends-Tendances", "fr", "presse"],
  "moustique.be": ["Moustique", "fr", "presse"], "lesoir.be": ["Le Soir", "fr", "presse"], "rtl.be": ["RTL", "fr", "presse"],
  "bruzz.be": ["Bruzz", "nl", "presse"], "vrt.be": ["VRT", "nl", "presse"], "v-nieuws.be": ["V-Nieuws (Vlaams Belang)", "nl", "parti"], "nnieuws.be": ["N-Nieuws", "nl", "presse"],
  "standaard.be": ["De Standaard", "nl", "presse"], "demorgen.be": ["De Morgen", "nl", "presse"], "hln.be": ["HLN", "nl", "presse"], "tijd.be": ["De Tijd", "nl", "presse"],
  "nieuwsblad.be": ["Het Nieuwsblad", "nl", "presse"], "p-magazine.com": ["P-Magazine", "nl", "presse"], "indegazette.be": ["In de Gazette", "nl", "presse"],
  "dekrantenkoppen.be": ["De Krantenkoppen", "nl", "presse"], "doorbraak.be": ["Doorbraak", "nl", "presse"], "nos.nl": ["NOS (Pays-Bas)", "nl", "presse"],
  "unizo.be": ["UNIZO", "nl", "organisation"], "vlaamsbelang.org": ["Vlaams Belang", "nl", "parti"], "knack.be": ["Knack", "nl", "presse"], "allepeilingen.be": ["Allepeilingen", "nl", "autre"],
  "brusselstimes.com": ["Brussels Times", "en", "presse"], "brusselssignal.eu": ["Brussels Signal", "en", "presse"], "belganewsagency.eu": ["Belga (anglais)", "en", "presse"],
  "politico.eu": ["Politico Europe", "en", "presse"], "aljazeera.com": ["Al Jazeera", "en", "presse"], "cnbc.com": ["CNBC / AP", "en", "presse"],
  "apnews.com": ["AP", "en", "presse"], "usnews.com": ["US News / Reuters", "en", "presse"], "abc.net.au": ["ABC", "en", "presse"],
  "euronews.com": ["Euronews", "en", "presse"], "world-nuclear-news.org": ["World Nuclear News", "en", "presse"], "msn.com": ["MSN (reprise)", "en", "presse"],
  "dekamer.be": ["Chambre", "inst", "institution"], "lachambre.be": ["Chambre", "inst", "institution"], "senate.be": ["Sénat", "inst", "institution"],
  "nbb.be": ["Banque nationale", "inst", "institution"], "onem.be": ["ONEM", "inst", "institution"], "elections.fgov.be": ["SPF Intérieur, élections", "inst", "institution"],
  "justice.belgium.be": ["SPF Justice", "inst", "institution"], "inasti.be": ["INASTI", "inst", "institution"], "news.belgium.be": ["Chancellerie", "inst", "institution"],
  "bosa.belgium.be": ["SPF BOSA", "inst", "institution"], "hvw-capac.fgov.be": ["CAPAC", "inst", "institution"], "diplomatie.belgium.be": ["SPF Affaires étrangères", "inst", "institution"],
  "economy-finance.ec.europa.eu": ["Commission européenne", "inst", "institution"], "curia.europa.eu": ["Cour de justice de l'UE", "inst", "institution"],
  "crisp.be": ["CRISP", "fr", "recherche"], "orbi.uliege.be": ["ULiège (ORBi)", "fr", "recherche"], "belux.edmo.eu": ["EDMO BELUX", "fr", "recherche"],
  "lacsc.be": ["CSC", "fr", "organisation"], "fgtb.be": ["FGTB", "fr", "organisation"], "ucm.be": ["UCM", "fr", "organisation"],
  "ptb.be": ["PTB", "fr", "parti"], "jeunesmr.be": ["Jeunes MR", "fr", "parti"], "sarahschlitz.be": ["Sarah Schlitz (Ecolo)", "fr", "parti"],
  "en.wikipedia.org": ["Wikipedia", "en", "encyclopedie"], "fr.wikipedia.org": ["Wikipédia", "fr", "encyclopedie"],
};
const LANGUES = { fr: "Français", nl: "Néerlandais", en: "Anglais", inst: "Institutionnel", autre: "Autre" };
const CATS = { presse: "Presse", institution: "Institutions", recherche: "Recherche", organisation: "Syndicats et organisations", parti: "Partis et élus", encyclopedie: "Encyclopédie", autre: "Autres" };
const IGNORE = ["w3.org", "creativecommons.org", "github.com", "ouaisfieu.github.io", "static-content.rtbf.be"];

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(json|md|njk)$/.test(f)) out.push(p);
  }
  return out;
}

export default function () {
  const urls = new Map();
  const add = (u, t) => {
    u = u.replace(/[).,]+$/, "");
    if (!/^https?:\/\//.test(u)) return;
    const host = new URL(u).hostname.replace(/^www\./, "");
    if (IGNORE.includes(host)) return;
    if (!urls.has(u)) urls.set(u, { u, t: t || host, host });
    else if (t && urls.get(u).t === host) urls.get(u).t = t;
  };
  for (const file of walk(SRC)) {
    if (file.endsWith("sourcesIndex.js")) continue;
    const s = readFileSync(file, "utf8");
    for (const m of s.matchAll(/"t":\s*"((?:[^"\\]|\\.)*)",\s*"u":\s*"([^"]+)"/g)) add(m[2], m[1]);
    for (const m of s.matchAll(/\{t:\s*"((?:[^"\\]|\\.)*)",\s*u:\s*"([^"]+)"\}/g)) add(m[2], m[1]);
    for (const m of s.matchAll(/<a href="(https?:[^"]+)"[^>]*>([^<]+)<\/a>/g)) add(m[1], m[2]);
    for (const m of s.matchAll(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g)) add(m[2], m[1]);
  }
  const medias = new Map();
  for (const x of urls.values()) {
    const [nom, langue, cat] = MEDIAS[x.host] || [x.host, "autre", "autre"];
    const key = nom;
    const m = medias.get(key) || { nom, langue, cat, n: 0, liens: [] };
    m.n++; m.liens.push(x);
    medias.set(key, m);
  }
  const list = [...medias.values()].sort((a, b) => b.n - a.n || a.nom.localeCompare(b.nom));
  const byLang = Object.entries(LANGUES).map(([k, label]) => ({ k, label, n: list.filter((m) => m.langue === k).reduce((s, m) => s + m.n, 0) }));
  const presse = list.filter((m) => m.cat === "presse");
  const pressLang = ["fr", "nl", "en"].map((k) => ({ k, label: LANGUES[k], n: presse.filter((m) => m.langue === k).reduce((s, m) => s + m.n, 0) }));
  return { total: urls.size, medias: list, byLang, pressLang, cats: CATS, langues: LANGUES };
}
