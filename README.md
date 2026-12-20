# Crise politique belge

Site statique (JAMstack) qui explique la crise politique fédérale belge de 2026 : chute du gouvernement De Wever (« Arizona ») le 12 décembre 2026, budget, affaire Verlinden, réformes en vigueur, partis, sondages, scénarios de sortie, guide pour voter en 2027, et une analyse critique : responsabilités acteur par acteur (`responsabilites.json`), entorses à la légalité et à l'égalité, lectures concurrentes et angles morts.

Chaque fait est daté et sourcé, avec un niveau de fiabilité (confirmé, probable, attribué, contesté). La page **Vérification** liste les contradictions entre sources et la façon dont elles ont été tranchées.

**En ligne :** https://ouaisfieu.github.io/crisis/

## Stack

- [Eleventy 3](https://www.11ty.dev/) : génération statique à partir de Markdown, Nunjucks et données JSON.
- [Pagefind](https://pagefind.app/) : recherche plein texte générée au build, sans serveur.
- Graphiques en SVG générés au build (aucune bibliothèque JavaScript).
- Déploiement automatique sur GitHub Pages par GitHub Actions à chaque push sur `main`.

## Développer

```bash
npm install
npm start          # serveur local avec rechargement
npm run check      # cohérence des données (sources, statuts, total des sièges)
npm run build      # génère _site/ et l'index de recherche
```

## Mettre à jour le contenu

La plupart des contenus vivent dans `src/_data/` :

| Fichier | Contenu |
|---|---|
| `site.json` | Titre, **date de mise à jour**, navigation |
| `chronologie.json` | Événements (date, catégorie, texte, statut, sources) |
| `partis.json` | Fiches des partis et sièges |
| `sondages.json` | Sondages par région et historique |
| `economie.json` | Projections BNB et Commission, notes de crédit |
| `verification.json` | Contradictions entre sources et verdicts |

Les pages rédigées sont dans `src/*.md` et `src/*.njk`. Pour ajouter un événement, ajoutez une entrée à `chronologie.json` avec au moins une source en ligne, puis lancez `npm run check`.

## Licence

Contenu sous licence CC BY 4.0.
