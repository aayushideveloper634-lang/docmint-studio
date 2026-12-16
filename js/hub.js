/* ==========================================================================
   DocMint Studio - Homepage Tool Search & Category Filtering
   ========================================================================== */

(function () {
  "use strict";

  document.addEventListener("DOMContentLoaded", () => {
    const grid = document.getElementById("tools-grid");
    if (!grid) return;

    const searchInput = document.getElementById("tool-search-input");
    const clearBtn = document.getElementById("tool-search-clear");
    const tabs = Array.from(document.querySelectorAll("[data-filter-cat]"));
    const cards = Array.from(grid.querySelectorAll(".tool-card"));
    const emptyState = document.getElementById("tools-empty-state");
    const resetBtn = document.getElementById("tools-reset-btn");

    const state = {
      category: "all",
      query: ""
    };

    const params = new URLSearchParams(window.location.search);
    const paramCat = params.get("category");
    if (paramCat) {
      const found = tabs.find((t) => t.dataset.filterCat.toLowerCase() === paramCat.toLowerCase());
      if (found) state.category = found.dataset.filterCat;
    }

    function render() {
      const q = state.query.toLowerCase();
      let visible = 0;

      cards.forEach((card) => {
        const title = (card.dataset.title || "").toLowerCase();
        const desc = (card.dataset.desc || "").toLowerCase();
        const kw = (card.dataset.keywords || "").toLowerCase();
        const cat = card.dataset.category || "";

        const matchCat = state.category === "all" || cat === state.category;
        const matchQuery = !q || title.includes(q) || desc.includes(q) || kw.includes(q) || cat.toLowerCase().includes(q);
        const show = matchCat && matchQuery;

        card.classList.toggle("is-hidden", !show);
        if (show) visible += 1;
      });

      tabs.forEach((tab) => {
        const active = tab.dataset.filterCat === state.category;
        tab.classList.toggle("is-active", active);
        tab.setAttribute("aria-pressed", active ? "true" : "false");
      });

      if (clearBtn) {
        clearBtn.classList.toggle("is-visible", state.query.length > 0);
      }

      if (emptyState) {
        emptyState.classList.toggle("is-visible", visible === 0);
      }
    }

    if (searchInput) {
      searchInput.addEventListener("input", () => {
        state.query = searchInput.value.trim();
        render();
      });
    }

    if (clearBtn && searchInput) {
      clearBtn.addEventListener("click", () => {
        searchInput.value = "";
        state.query = "";
        render();
        searchInput.focus();
      });
    }

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        state.category = tab.dataset.filterCat;
        render();
      });
    });

    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        state.category = "all";
        state.query = "";
        if (searchInput) searchInput.value = "";
        render();
      });
    }

    render();
  });
})();
