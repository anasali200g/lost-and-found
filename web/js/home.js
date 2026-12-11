/**
 * Home page controller: loads stats, handles search & filters, renders item cards.
 */

import { getItems, getStats, searchItems } from "./api.js";
import { t } from "./i18n.js";
import { createItemCard, el, initNavbar, renderErrorBanner } from "./ui.js";

initNavbar("home");

const state = {
  type: "",
  category: "",
  status: "",
  location: "",
  query: "",
  knownLocations: new Set(),
};

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const clearSearchBtn = document.getElementById("clear-search-btn");
const statusFilter = document.getElementById("status-filter");
const locationFilter = document.getElementById("location-filter");
const itemsGrid = document.getElementById("items-grid");
const errorSlot = document.getElementById("home-error-slot");

const typeButtons = document.querySelectorAll("[data-type-filter]");
const categoryButtons = document.querySelectorAll("[data-cat-filter]");

function showSkeletons(count = 6) {
  itemsGrid.textContent = "";
  for (let i = 0; i < count; i++) {
    itemsGrid.appendChild(el("div", { className: "skeleton", "aria-hidden": "true" }));
  }
}

function renderEmptyState(message) {
  itemsGrid.textContent = "";
  itemsGrid.appendChild(
    el(
      "div",
      { className: "empty-state", style: "grid-column: 1 / -1;" },
      el("h3", { text: t("home.emptyTitle") }),
      el("p", { className: "muted", text: message })
    )
  );
}

async function loadStats() {
  try {
    const stats = await getStats();
    document.getElementById("stat-lost").textContent = String(stats.lost);
    document.getElementById("stat-found").textContent = String(stats.found);
    document.getElementById("stat-matched").textContent = String(stats.matched);
    document.getElementById("stat-returned").textContent = String(stats.returned);
  } catch {
    // Error banner is handled by the items loader if the API is unreachable
  }
}

function syncLocationOptions(items) {
  let added = false;
  for (const item of items) {
    const loc = String(item.location || "").trim().toLowerCase();
    if (loc && !state.knownLocations.has(loc)) {
      state.knownLocations.add(loc);
      added = true;
    }
  }
  if (!added && locationFilter.options.length > 1) return;

  const selected = state.location;
  locationFilter.textContent = "";
  locationFilter.appendChild(
    el("option", { value: "", "data-i18n": "home.filterLocAll", text: t("home.filterLocAll") })
  );

  const sorted = Array.from(state.knownLocations).sort();
  for (const loc of sorted) {
    locationFilter.appendChild(el("option", { value: loc, text: loc }));
  }
  locationFilter.value = selected;
}

async function loadItems() {
  errorSlot.textContent = "";
  showSkeletons();

  try {
    let items;
    if (state.query) {
      items = await searchItems(state.query);
      if (state.type) {
        items = items.filter((item) => String(item.type).toUpperCase() === state.type);
      }
      if (state.category) {
        items = items.filter((item) => String(item.category).toLowerCase() === state.category);
      }
      if (state.status) {
        items = items.filter((item) => String(item.status).toUpperCase() === state.status);
      }
    } else {
      items = await getItems({
        type: state.type,
        category: state.category,
        status: state.status,
      });
    }

    syncLocationOptions(items);

    if (state.location) {
      items = items.filter(
        (item) => String(item.location || "").trim().toLowerCase() === state.location
      );
    }

    itemsGrid.textContent = "";
    if (!items.length) {
      renderEmptyState(
        state.query
          ? t("home.emptySearch", { query: state.query })
          : t("home.emptyFilters")
      );
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of items) {
      frag.appendChild(createItemCard(item));
    }
    itemsGrid.appendChild(frag);
  } catch (err) {
    itemsGrid.textContent = "";
    renderErrorBanner(
      errorSlot,
      err.message || t("home.loadError"),
      () => {
        loadStats();
        loadItems();
      }
    );
  }
}

function updateActiveButtons(buttons, activeAttr, activeValue) {
  buttons.forEach((btn) => {
    const val = btn.getAttribute(activeAttr) || "";
    const isActive = val === activeValue;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });
}

typeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.type = btn.getAttribute("data-type-filter") || "";
    updateActiveButtons(typeButtons, "data-type-filter", state.type);
    loadItems();
  });
});

categoryButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.category = btn.getAttribute("data-cat-filter") || "";
    updateActiveButtons(categoryButtons, "data-cat-filter", state.category);
    loadItems();
  });
});

searchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  state.query = searchInput.value.trim();
  clearSearchBtn.hidden = !state.query;
  loadItems();
});

statusFilter.addEventListener("change", () => {
  state.status = statusFilter.value;
  loadItems();
});

locationFilter.addEventListener("change", () => {
  state.location = locationFilter.value;
  loadItems();
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  state.query = "";
  clearSearchBtn.hidden = true;
  loadItems();
});

window.addEventListener("lf:langchange", () => {
  loadItems();
});

loadStats();
loadItems();
