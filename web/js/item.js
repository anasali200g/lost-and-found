/**
 * Item detail page controller: displays item metadata, handles "This is mine" claims,
 * and loads possible matches sorted descending by score.
 */

import { createClaim, getItem, getMatches } from "./api.js";
import { t } from "./i18n.js";
import {
  createCategoryVisual,
  createScoreRing,
  createStatusBadge,
  createTypeBadge,
  el,
  initNavbar,
  normalizeCategory,
  renderErrorBanner,
  showToast,
  withMockParam,
} from "./ui.js";

initNavbar("home");

const params = new URLSearchParams(window.location.search);
const itemId = params.get("id");

const errorSlot = document.getElementById("item-error-slot");
const detailSlot = document.getElementById("item-detail-slot");
const matchesSection = document.getElementById("matches-section");
const matchesRow = document.getElementById("possible-matches-row");

const claimModal = document.getElementById("claim-modal");
const closeClaimBtn = document.getElementById("close-claim-modal");
const cancelClaimBtn = document.getElementById("cancel-claim-btn");
const claimForm = document.getElementById("claim-form");
const submitClaimBtn = document.getElementById("submit-claim-btn");
const claimModalBanner = document.getElementById("claim-modal-banner");

let currentItem = null;

function render404(message = t("item.notFoundMsg")) {
  detailSlot.textContent = "";
  matchesSection.hidden = true;
  detailSlot.appendChild(
    el(
      "div",
      { className: "empty-state" },
      el("span", { className: "badge badge-lost", text: t("item.notFoundBadge") }),
      el("h1", { style: "margin: 14px 0 8px;", text: t("item.notFoundTitle") }),
      el("p", { className: "muted", text: message }),
      el("a", {
        className: "btn btn-primary",
        style: "margin-top: 14px;",
        href: withMockParam("index.html"),
        text: t("item.browseAll"),
      })
    )
  );
}

function renderItemDetail(item) {
  detailSlot.textContent = "";
  const isLocked = item.status === "CLAIMED" || item.status === "RETURNED";
  const keywords = Array.isArray(item.keywords) ? item.keywords : [];
  const cat = normalizeCategory(item.category);

  const photoPane = el(
    "div",
    { className: "detail-photo" },
    createCategoryVisual(cat, item.title || "Item photo", item.imageUrl || ""),
    el(
      "div",
      { className: "detail-photo-overlay" },
      el("div", { style: "display:flex;gap:8px;align-items:center;" }, createTypeBadge(item.type), createStatusBadge(item.status)),
      el("span", { className: "badge badge-open mono", text: `ID #${item.id}` })
    )
  );

  const claimButton = el("button", {
    type: "button",
    id: "open-claim-btn",
    className: "btn btn-primary",
    disabled: isLocked,
    text: isLocked
      ? t("item.itemLocked", { status: t(`status.${item.status}`) })
      : t("item.thisIsMine"),
    onClick: openClaimModal,
  });

  const shareButton = el("button", {
    type: "button",
    id: "share-item-btn",
    className: "btn btn-glass",
    text: t("item.shareBtn"),
    onClick: async () => {
      const shareData = {
        title: item.title || "Lost&Found",
        text: t("item.shareText", { title: item.title || `#${item.id}` }),
        url: window.location.href,
      };
      try {
        if (navigator.share) {
          await navigator.share(shareData);
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
      try {
        await navigator.clipboard.writeText(window.location.href);
        showToast(t("item.shareCopied"), "success");
      } catch {
        showToast(window.location.href, "info");
      }
    },
  });

  const infoPane = el(
    "div",
    {},
    el(
      "div",
      { style: "display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;" },
      el("span", { className: "mono muted", text: `ID #${item.id}` }),
      createStatusBadge(item.status)
    ),
    el("h1", {
      style: "margin: 10px 0 10px; font-size: clamp(1.6rem, 2.8vw, 2.2rem); line-height: 1.2;",
      text: item.title || t("common.untitled"),
    }),
    el("p", {
      className: "muted",
      style: "margin: 0;",
      text: item.description || t("item.noDesc"),
    }),
    el(
      "div",
      { className: "detail-meta-grid" },
      el(
        "div",
        { className: "meta-tile" },
        el("span", { className: "meta-tile-label", text: t("item.catLabel") }),
        el("strong", { text: t(`cat.${cat}`) })
      ),
      el(
        "div",
        { className: "meta-tile" },
        el("span", { className: "meta-tile-label", text: t("item.locLabel") }),
        el("strong", { text: item.location || t("common.campus") })
      ),
      el(
        "div",
        { className: "meta-tile" },
        el("span", { className: "meta-tile-label", text: t("item.dateLabel") }),
        el("strong", { className: "mono", text: item.date || "—" })
      ),
      el(
        "div",
        { className: "meta-tile" },
        el("span", { className: "meta-tile-label", text: t("item.typeLabel") }),
        el("strong", { text: t(`type.${String(item.type || "LOST").toUpperCase()}`) })
      )
    ),
    keywords.length
      ? el(
          "div",
          { className: "keyword-list" },
          keywords.map((kw) => el("span", { className: "keyword-chip", text: kw }))
        )
      : null,
    el("div", { id: "claim-result-slot", style: "margin-bottom: 14px;" }),
    el(
      "div",
      { style: "display:flex;align-items:center;gap:12px;flex-wrap:wrap;" },
      claimButton,
      shareButton,
      isLocked
        ? el("span", { className: "muted", style: "font-size:0.86rem;", text: t("item.closedNote") })
        : null
    )
  );

  detailSlot.appendChild(el("section", { className: "detail-hero glass-panel" }, photoPane, infoPane));
}

async function loadMatches(id) {
  matchesRow.textContent = "";
  try {
    const matches = await getMatches(id);
    if (!matches.length) {
      matchesSection.hidden = false;
      matchesRow.appendChild(
        el(
          "div",
          { className: "empty-state", style: "grid-column: 1 / -1; padding: 26px;" },
          el("p", { className: "muted", style: "margin:0;", text: t("item.noMatches") })
        )
      );
      return;
    }

    matchesSection.hidden = false;
    const enriched = await Promise.all(
      matches.map(async (m) => {
        const targetId = m.itemId ?? m.id;
        try {
          const targetItem = await getItem(targetId);
          return { targetItem, score: m.score, targetId };
        } catch {
          return { targetItem: null, score: m.score, targetId };
        }
      })
    );

    for (const entry of enriched) {
      const target = entry.targetItem;
      const title = target ? target.title : `Item #${entry.targetId}`;
      const cat = target ? target.category : "other";
      const href = withMockParam(`item.html?id=${encodeURIComponent(entry.targetId)}`);

      matchesRow.appendChild(
        el(
          "a",
          { className: "match-card", href },
          el("div", { className: "match-thumb" }, createCategoryVisual(cat, title, target?.imageUrl || "")),
          el(
            "div",
            { className: "match-info" },
            el("h4", { text: title }),
            el("p", { className: "mono", text: `ID #${entry.targetId}` })
          ),
          createScoreRing(entry.score, "sm")
        )
      );
    }
  } catch {
    matchesSection.hidden = true;
  }
}

function openClaimModal() {
  claimModalBanner.textContent = "";
  claimModal.hidden = false;
  document.getElementById("claimer-name").focus();
}

function closeClaimModal() {
  claimModal.hidden = true;
}

closeClaimBtn.addEventListener("click", closeClaimModal);
cancelClaimBtn.addEventListener("click", closeClaimModal);
claimModal.addEventListener("click", (event) => {
  if (event.target === claimModal) closeClaimModal();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !claimModal.hidden) closeClaimModal();
});

function setClaimError(fieldName, msg) {
  const wrapper = document.querySelector(`[data-claim-field="${fieldName}"]`);
  const errEl = document.getElementById(`error-${fieldName}`);
  if (wrapper) wrapper.classList.toggle("has-error", Boolean(msg));
  if (errEl) errEl.textContent = msg || "";
}

claimForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentItem) return;

  claimModalBanner.textContent = "";
  const claimerName = document.getElementById("claimer-name").value.trim();
  const claimerContact = document.getElementById("claimer-contact").value.trim();
  const proof = document.getElementById("claimer-proof").value.trim();

  let valid = true;
  if (!claimerName) {
    setClaimError("claimerName", t("val.claimerName"));
    valid = false;
  } else {
    setClaimError("claimerName", "");
  }

  if (!/^\d{8,15}$/.test(claimerContact)) {
    setClaimError("claimerContact", t("val.claimerContact"));
    valid = false;
  } else {
    setClaimError("claimerContact", "");
  }

  if (!proof) {
    setClaimError("proof", t("val.proof"));
    valid = false;
  } else {
    setClaimError("proof", "");
  }

  if (!valid) return;

  submitClaimBtn.disabled = true;
  submitClaimBtn.textContent = t("item.submittingClaim");

  try {
    const res = await createClaim({
      itemId: Number(currentItem.id),
      claimerName,
      claimerContact,
      proof,
    });
    const position = res?.claim?.position ?? 1;
    const msg = t("item.claimSuccess", { position });

    closeClaimModal();
    claimForm.reset();

    const resultSlot = document.getElementById("claim-result-slot");
    if (resultSlot) {
      resultSlot.textContent = "";
      resultSlot.appendChild(
        el("div", { className: "banner banner-success", role: "status", text: msg })
      );
    }
    showToast(msg, "success");
  } catch (err) {
    renderErrorBanner(claimModalBanner, err.message || t("item.claimFailed"));
  } finally {
    submitClaimBtn.disabled = false;
    submitClaimBtn.textContent = t("item.submitClaim");
  }
});

async function init() {
  if (!itemId) {
    render404(t("item.missingIdMsg"));
    return;
  }

  detailSlot.appendChild(el("div", { className: "skeleton", style: "min-height: 360px;" }));

  try {
    const item = await getItem(itemId);
    if (!item || !item.id) {
      render404();
      return;
    }
    currentItem = item;
    document.title = `${item.title || `Item #${item.id}`} — Lost&Found`;
    renderItemDetail(item);
    loadMatches(item.id);
  } catch (err) {
    if (err.status === 404) {
      render404();
    } else {
      detailSlot.textContent = "";
      renderErrorBanner(errorSlot, err.message || t("item.loadFailed"), init);
    }
  }
}

window.addEventListener("lf:langchange", () => {
  if (currentItem) {
    renderItemDetail(currentItem);
    loadMatches(currentItem.id);
  } else if (!itemId) {
    render404(t("item.missingIdMsg"));
  }
});

init();
