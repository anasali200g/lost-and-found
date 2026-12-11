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
const photoInput = document.getElementById("field-photo");
const removePhotoBtn = document.getElementById("remove-photo-btn");
const photoPreviewRow = document.getElementById("photo-preview-row");
const photoPreviewImg = document.getElementById("photo-preview-img");
const photoPreviewName = document.getElementById("photo-preview-name");

let uploadedImageData = "";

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

function compressImageToJpeg(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Read error"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image"));
      img.onload = () => {
        const maxSide = 900;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxSide || height > maxSide) {
          if (width >= height) {
            height = Math.round((height * maxSide) / width);
            width = maxSide;
          } else {
            width = Math.round((width * maxSide) / height);
            height = maxSide;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function clearSelectedPhoto() {
  uploadedImageData = "";
  photoInput.value = "";
  photoPreviewImg.removeAttribute("src");
  photoPreviewName.textContent = "";
  photoPreviewRow.hidden = true;
  removePhotoBtn.hidden = true;
  setFieldError("photo", "");
}

photoInput.addEventListener("change", async () => {
  const file = photoInput.files && photoInput.files[0];
  if (!file) {
    clearSelectedPhoto();
    return;
  }
  try {
    setFieldError("photo", "");
    uploadedImageData = await compressImageToJpeg(file);
    photoPreviewImg.src = uploadedImageData;
    photoPreviewName.textContent = file.name;
    photoPreviewRow.hidden = false;
    removePhotoBtn.hidden = false;
  } catch {
    clearSelectedPhoto();
    setFieldError("photo", t("report.photoInvalid"));
  }
});

removePhotoBtn.addEventListener("click", clearSelectedPhoto);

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
  if (uploadedImageData) {
    values.imageData = uploadedImageData;
  }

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
      el("div", { className: "match-thumb" }, createCategoryVisual(category, title, item?.imageUrl || "")),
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
