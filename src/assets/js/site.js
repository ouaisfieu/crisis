// Thème clair/sombre
(function () {
  var btn = document.querySelector(".theme-toggle");
  if (btn) {
    btn.addEventListener("click", function () {
      var root = document.documentElement;
      var dark = root.dataset.theme
        ? root.dataset.theme === "dark"
        : window.matchMedia("(prefers-color-scheme: dark)").matches;
      root.dataset.theme = dark ? "light" : "dark";
      try { localStorage.setItem("theme", root.dataset.theme); } catch (e) {}
    });
  }

  // Recherche plein texte (Pagefind, généré au build)
  if (window.PagefindUI && document.getElementById("search")) {
    new PagefindUI({ element: "#search", showSubResults: true, translations: { placeholder: "Rechercher dans le site" } });
  }

  // Filtres de la chronologie
  var filters = document.querySelectorAll("[data-filter]");
  if (filters.length) {
    var items = document.querySelectorAll(".tl-item");
    filters.forEach(function (b) {
      b.addEventListener("click", function () {
        var cat = b.dataset.filter;
        filters.forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
        items.forEach(function (it) {
          it.hidden = cat !== "all" && it.dataset.cat !== cat;
        });
      });
    });
  }
})();
