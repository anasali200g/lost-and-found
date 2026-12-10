/**
 * Report page controller: validates the form, posts to /api/items,
 * and loads details for each backend-suggested match.
 */

import { createItem, getItem } from "./api.js";
import { t } from "./i18n.js";
import {
  createCategoryVisual,
  createScoreRing,
  createTypeBadge,
  el,
  initNavbar,
  renderErrorBanner,
  showToast,
  withMockParam,
} from "./ui.js";

initNavbar("report");

const form = document.getElementById("report-form");
const submitBtn = document.getElementById("submit-btn");
const typeInput = document.getElementById("field-type");
const dateInput = document.getElementById("field-date");
const typeButtons = document.querySelectorAll("[data-report-type]");
const bannerSlot = document.getElementById("report-banner-slot");
const matchesContainer = document.getElementById("matches-container");

function getTodayLocalISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

dateInput.max = getTodayLocalISO();
dateInput.value = getTodayLocalISO();

typeButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const selected = btn.getAttribute("data-report-type") || "LOST";
    typeInput.value = selected;
    typeButtons.forEach((b) => {
      const active = b === btn;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
  });
});

function setFieldError(fieldName, message) {
  const wrapper = document.querySelector(`[data-field="${fieldName}"]`);
  const errorEl = document.getElementById(`error-${fieldName}`);
  if (wrapper) wrapper.classList.toggle("has-error", Boolean(message));
  if (errorEl) errorEl.textContent = message || "";
}

function validateForm() {
  const values = {
    type: typeInput.value,
    title: document.getElementById("field-title").value.trim(),
    description: document.getElementById("field-description").value.trim(),
    category: document.getElementById("field-category").value,
    location: document.getElementById("field-location").value.trim(),
    date: dateInput.value,
    contactName: document.getElementById("field-contactName").value.trim(),
    contactPhone: document.getElementById("field-contactPhone").value.trim(),
  };

  let isValid = true;

  const requiredFields = [
    ["title", t("val.title")],
    ["description", t("val.description")],
    ["category", t("val.category")],
    ["location", t("val.location")],
    ["date", t("val.date")],
    ["contactName", t("val.contactName")],
    ["contactPhone", t("val.contactPhone")],
  ];

  for (const [field, msg] of requiredFields) {
    if (!values[field]) {
      setFieldError(field, msg);
      isValid = false;
    } else {
      setFieldError(field, "");
    }
  }

  if (values.contactPhone && !/^\d{8,15}$/.test(values.contactPhone)) {
    setFieldError("contactPhone", t("val.phoneFormat"));
    isValid = false;
  }

  const today = getTodayLocalISO();
  if (values.date && values.date > today) {
    setFieldError("date", t("val.dateFuture"));
    isValid = false;
  }

  return isValid ? values : null;
}

let lastSubmittedMatches = null;

async function renderMatchResults(matches) {
  lastSubmittedMatches = matches;
  matchesContainer.textContent = "";

  if (!matches || matches.length === 0) {
    matchesContainer.appendChild(
      el(
        "div",
        { className: "empty-state", style: "padding: 30px 20px;" },
        el("h3", { style: "font-size: 1.02rem;", text: t("report.noMatchesTitle") }),
        el("p", {
          className: "muted",
          style: "margin: 0; font-size: 0.9rem;",
          text: t("report.noMatchesBody"),
        })
      )
    );
    return;
  }

  const list = el("div", { className: "match-list" });
  matchesContainer.appendChild(list);

  // Fetch details for each matched item ID to render its photo and title
  const enriched = await Promise.all(
    matches.map(async (match) => {
      const targetId = match.itemId ?? match.id;
      try {
        const item = await getItem(targetId);
        return { item, score: match.score, targetId };
      } catch {
        return { item: null, score: match.score, targetId };
      }
    })
  );

  for (const entry of enriched) {
    const item = entry.item;
    const title = item ? item.title : `Item #${entry.targetId}`;
    const category = item ? item.category : "other";
    const metaText = item
      ? `${item.location || t("common.campus")} • ${item.date || ""}`
      : `ID #${entry.targetId}`;
    const viewHref = withMockParam(`item.html?id=${encodeURIComponent(entry.targetId)}`);

    const card = el(
      "div",
      { className: "match-card" },
      el("div", { className: "match-thumb" }, createCategoryVisual(category, title)),
      el(
        "div",
        { className: "match-info" },
        el("h4", { text: title }),
        el(
          "div",
          { style: "display:flex;align-items:center;gap:6px;margin-bottom:4px;" },
          item ? createTypeBadge(item.type) : null,
          el("span", { className: "mono muted", style: "font-size:0.75rem;", text: `ID #${entry.targetId}` })
        ),
        el("p", { text: metaText })
      ),
      createScoreRing(entry.score, "sm"),
      el("a", { className: "btn btn-glass btn-sm", href: viewHref, text: t("report.viewItem") })
    );
    list.appendChild(card);
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  bannerSlot.textContent = "";

  const payload = validateForm();
  if (!payload) return;

  submitBtn.disabled = true;
  submitBtn.textContent = t("report.submittingBtn");

  try {
    const response = await createItem(payload);
    const createdItem = response?.item || response;
    const matches = Array.isArray(response?.matches) ? response.matches : [];
    const newId = createdItem?.id;

    const itemUrl = newId ? withMockParam(`item.html?id=${encodeURIComponent(newId)}`) : null;
    bannerSlot.appendChild(
      el(
        "div",
        { className: "banner banner-success", role: "status" },
        el(
          "span",
          {},
          t("report.successPrefix"),
          newId ? el("strong", { className: "mono", text: `ID #${newId}` }) : null
        ),
        itemUrl
          ? el("a", { className: "btn btn-glass btn-sm", href: itemUrl, text: t("report.openItem") })
          : null
      )
    );

    showToast(`${t("report.toastCreated")}${newId ? ` (ID #${newId})` : ""}`, "success");
    await renderMatchResults(matches);
  } catch (err) {
    renderErrorBanner(bannerSlot, err.message || t("report.submitFailed"));
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = t("report.submitBtn");
  }
});

window.addEventListener("lf:langchange", () => {
  if (lastSubmittedMatches !== null) {
    renderMatchResults(lastSubmittedMatches);
  }
});
