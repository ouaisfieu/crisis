// Vérifie la cohérence des données : JSON valide, sources présentes, statuts connus.
import { readFileSync } from "node:fs";

const load = (f) => JSON.parse(readFileSync(new URL(`../src/_data/${f}`, import.meta.url)));
const STATUTS = ["confirme", "probable", "attribue", "conteste", "inconnu", "hypothese", "deduit"];
let errors = 0;
const fail = (msg) => { errors++; console.error("✗", msg); };

const chrono = load("chronologie.json");
const isos = new Set();
for (const e of chrono.events) {
  if (isos.has(e.iso)) fail(`iso en double : ${e.iso}`);
  isos.add(e.iso);
  if (!chrono.categories[e.cat]) fail(`catégorie inconnue « ${e.cat} » (${e.iso})`);
  if (!STATUTS.includes(e.statut)) fail(`statut inconnu « ${e.statut} » (${e.iso})`);
  if (!e.sources?.some((s) => s.u)) fail(`aucune source en ligne pour ${e.iso} ${e.titre}`);
}
for (const v of load("verification.json")) if (!STATUTS.includes(v.statut)) fail(`statut inconnu : ${v.point}`);

const partis = load("partis.json");
const groupes = partis.reduce((n, p) => n + p.groupe2026, 0) + 2; // + 2 indépendants
if (groupes !== 150) fail(`la Chambre totalise ${groupes} sièges au lieu de 150`);
const majorite = partis.filter((p) => p.role === "Majorité sortante").reduce((n, p) => n + p.groupe2026, 0);
if (majorite !== 81) fail(`majorité sortante à ${majorite} sièges au lieu de 81`);
const elus = partis.reduce((n, p) => n + p.sieges2024, 0);
if (elus !== 150) fail(`les élus 2024 totalisent ${elus} au lieu de 150`);

for (const a of load("agenda.json")) {
  if (!STATUTS.includes(a.statut)) fail(`statut inconnu dans l'agenda : ${a.iso}`);
  if (!a.sources?.some((s) => s.u)) fail(`aucune source pour l'étape ${a.iso}`);
}
load("sondages.json");
load("economie.json");

if (errors) { console.error(`${errors} erreur(s)`); process.exit(1); }
console.log(`✓ Données cohérentes : ${chrono.events.length} événements, ${partis.length} partis, Chambre à 150 sièges, majorité sortante à 81.`);
