/**
 * Admin dashboard controller: manages sessionStorage X-Admin-Key,
 * head-claim spotlight, FIFO claims queue, inventory management,
 * linked-list/hashtable visuals, and session activity log.
 */

import {
  deleteItem,
  getItems,
  getPendingClaims,
  getStats,
  isMockMode,
  processClaim,
  setMockAdminPassword,
  updateItem,
} from "./api.js";
import { t } from "./i18n.js";
import {
  createCategoryVisual,
  createStatusBadge,
  createTypeBadge,
  el,
  initNavbar,
  normalizeCategory,
  renderErrorBanner,
  showToast,
  withMockParam,
} from "./ui.js";

initNavbar("admin");

const ADMIN_KEY_STORAGE = "lf_admin_key";
const ITEM_STATUSES = ["OPEN", "MATCHED", "CLAIMED", "RETURNED"];

const authGate = document.getElementById("auth-gate");
const authForm = document.getElementById("auth-form");
const authInput = document.getElementById("admin-key-input");
const authErrorSlot = document.getElementById("auth-error-slot");

const adminDashboard = document.getElementById("admin-dashboard");
const adminErrorSlot = document.getElementById("admin-error-slot");
const refreshBtn = document.getElementById("refresh-admin-btn");
const clearKeyBtn = document.getElementById("clear-key-btn");
const lockAdminBtn = document.getElementById("lock-admin-btn");

const pwModal = document.getElementById("pw-modal");
const pwForm = document.getElementById("pw-form");
const newAdminKeyInput = document.getElementById("new-admin-key-input");
const pwModalBanner = document.getElementById("pw-modal-banner");
const closePwModalBtn = document.getElementById("close-pw-modal");
const cancelPwBtn = document.getElementById("cancel-pw-btn");
const savePwBtn = document.getElementById("save-pw-btn");

const headSpotlight = document.getElementById("head-spotlight");
const spotlightClaimBadge = document.getElementById("spotlight-claim-badge");
const spotlightBody = document.getElementById("spotlight-body");

const queueContainer = document.getElementById("claims-queue-container");
const queueSizeBadge = document.getElementById("queue-size-badge");
const linkedListVisual = document.getElementById("linked-list-visual");

const hashTablePanel = document.getElementById("hashtable-panel");
const htZoneBadge = document.getElementById("ht-zone-badge");
const loadFactorValue = document.getElementById("load-factor-value");
const loadGaugeBar = document.getElementById("load-gauge-bar");
const loadGaugeFill = document.getElementById("load-gauge-fill");

const adminItemsContainer = document.getElementById("admin-items-container");
const adminItemsSearch = document.getElementById("admin-items-search");
const adminStatusButtons = document.querySelectorAll("[data-admin-status]");
const activityLogContainer = document.getElementById("admin-activity-log");

const state = {
  items: [],
  claims: [],
  statusFilter: "",
  searchQuery: "",
  activityLog: [],
};

function getStoredKey() {
  return sessionStorage.getItem(ADMIN_KEY_STORAGE) || "";
}

function setStoredKey(key) {
  sessionStorage.setItem(ADMIN_KEY_STORAGE, key);
}

function clearStoredKey(errorMessage = "") {
  sessionStorage.removeItem(ADMIN_KEY_STORAGE);
  adminDashboard.hidden = true;
  refreshBtn.hidden = true;
  clearKeyBtn.hidden = true;
  lockAdminBtn.hidden = true;
  authGate.hidden = false;
  authInput.value = "";
  if (errorMessage) {
    renderErrorBanner(authErrorSlot, errorMessage);
  } else {
    authErrorSlot.textContent = "";
  }
  authInput.focus();
}

function logActivity(key, vars, variant = "open") {
  const now = new Date();
  const time = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  state.activityLog.unshift({ key, vars, variant, time });
  if (state.activityLog.length > 10) state.activityLog.pop();
  renderActivityLog();
}

function renderActivityLog() {
  activityLogContainer.textContent = "";
  if (!state.activityLog.length) {
    activityLogContainer.appendChild(
      el("p", { className: "muted", style: "margin: 0; font-size: 0.9rem;", text: t("admin.logEmpty") })
    );
    return;
  }

  for (const entry of state.activityLog) {
    const badgeCls =
      entry.variant === "success"
        ? "badge badge-returned"
        : entry.variant === "danger"
        ? "badge badge-lost"
        : "badge badge-open";

    activityLogContainer.appendChild(
      el(
        "div",
        { className: "activity-entry" },
        el("span", { text: t(entry.key, entry.vars) }),
        el("span", { className: `${badgeCls} mono`, text: entry.time })
      )
    );
  }
}

function renderStats(stats) {
  document.getElementById("admin-stat-lost").textContent = String(stats.lost);
  document.getElementById("admin-stat-found").textContent = String(stats.found);
  document.getElementById("admin-stat-matched").textContent = String(stats.matched);
  document.getElementById("admin-stat-returned").textContent = String(stats.returned);
  document.getElementById("admin-stat-pending").textContent = String(stats.pending);

  // Only show the HashTable gauge if backend returned a numeric loadFactor
  if (typeof stats.loadFactor === "number" && Number.isFinite(stats.loadFactor)) {
    hashTablePanel.hidden = false;
    const clamped = Math.max(0, Math.min(1, stats.loadFactor));
    const pct = Math.round(clamped * 100);
    loadFactorValue.textContent = stats.loadFactor.toFixed(2);
    loadGaugeFill.style.width = `${pct}%`;
    loadGaugeBar.setAttribute("aria-valuenow", String(pct));

    if (stats.loadFactor >= 0.75) {
      htZoneBadge.className = "badge badge-lost";
      htZoneBadge.textContent = t("admin.htRehash");
    } else if (stats.loadFactor >= 0.5) {
      htZoneBadge.className = "badge badge-pending";
      htZoneBadge.textContent = t("admin.htModerate");
    } else {
      htZoneBadge.className = "badge badge-returned";
      htZoneBadge.textContent = t("admin.htHealthy");
    }
  } else {
    hashTablePanel.hidden = true;
  }
}

async function handleProcessHead(approve, claim, buttonsToDisable = []) {
  for (const b of buttonsToDisable) b.disabled = true;
  try {
    await processClaim(approve, getStoredKey());
    showToast(approve ? t("admin.approvedToast") : t("admin.rejectedToast"), "success");
    logActivity(
      approve ? "admin.logApproved" : "admin.logRejected",
      { id: claim.id, itemId: claim.itemId },
      approve ? "success" : "danger"
    );
    await loadDashboard();
  } catch (err) {
    if (err.status === 401) {
      clearStoredKey(t("admin.errSession401"));
      return;
    }
    showToast(err.message || t("admin.processFailed"), "error");
    for (const b of buttonsToDisable) b.disabled = false;
  }
}

function renderHeadSpotlight(claims) {
  spotlightBody.textContent = "";
  if (!claims.length) {
    headSpotlight.hidden = true;
    return;
  }

  headSpotlight.hidden = false;
  const head = claims[0];
  spotlightClaimBadge.textContent = `#${head.position ?? 1} • Claim #${head.id}`;

  const matchedItem = state.items.find((i) => Number(i.id) === Number(head.itemId));
  const cat = normalizeCategory(matchedItem?.category);
  const title = matchedItem?.title || `Item #${head.itemId}`;
  const itemHref = withMockParam(`item.html?id=${encodeURIComponent(head.itemId)}`);

  const approveBtn = el("button", {
    type: "button",
    className: "btn btn-success btn-sm",
    text: t("admin.approve"),
  });
  const rejectBtn = el("button", {
    type: "button",
    className: "btn btn-danger btn-sm",
    text: t("admin.reject"),
  });
  const inspectLink = el("a", {
    className: "btn btn-glass btn-sm",
    href: itemHref,
    text: t("admin.spotlightViewItem"),
  });

  approveBtn.addEventListener("click", () =>
    handleProcessHead(true, head, [approveBtn, rejectBtn])
  );
  rejectBtn.addEventListener("click", () =>
    handleProcessHead(false, head, [approveBtn, rejectBtn])
  );

  const itemSummary = el(
    "div",
    { className: "spotlight-item-box" },
    el("div", { className: "match-thumb" }, createCategoryVisual(cat, title)),
    el(
      "div",
      { style: "min-width: 0;" },
      el(
        "div",
        { style: "display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:4px;" },
        matchedItem ? createTypeBadge(matchedItem.type) : null,
        el("span", { className: "mono muted", style: "font-size:0.78rem;", text: `ID #${head.itemId}` })
      ),
      el("div", { style: "font-weight: 700; margin-bottom: 2px;", text: title }),
      el("div", {
        className: "muted",
        style: "font-size: 0.84rem;",
        text: `${head.claimerName || "Unknown"} • ${head.claimerContact || ""}`,
      })
    )
  );

  const proofBox = el(
    "div",
    { className: "spotlight-proof-box" },
    el("span", { className: "meta-tile-label", text: t("admin.spotlightProof") }),
    el("div", { style: "font-size: 0.92rem;", text: head.proof || "—" })
  );

  const actions = el("div", { className: "spotlight-actions" }, approveBtn, rejectBtn, inspectLink);
  spotlightBody.append(itemSummary, proofBox, actions);
}

function renderLinkedList(claims) {
  linkedListVisual.textContent = "";
  queueSizeBadge.textContent = t("admin.queueSize", { count: claims.length });

  if (!claims.length) {
    linkedListVisual.appendChild(el("span", { className: "ll-null", text: "head → null" }));
    return;
  }

  claims.forEach((claim, index) => {
    const isHead = index === 0;
    const isTail = index === claims.length - 1;
    const ptrLabel = isHead && isTail ? "HEAD/TAIL" : isHead ? "HEAD" : isTail ? "TAIL" : "next";

    const node = el(
      "div",
      { className: isHead ? "ll-node is-head" : "ll-node" },
      el("span", { className: "ll-data", text: `Claim #${claim.id} (Item #${claim.itemId})` }),
      el("span", { className: "ll-ptr", text: ptrLabel })
    );
    linkedListVisual.appendChild(node);
    linkedListVisual.appendChild(el("span", { className: "ll-arrow", text: "→" }));
  });

  linkedListVisual.appendChild(el("span", { className: "ll-null", text: "null" }));
}

function renderClaimsQueue(claims) {
  queueContainer.textContent = "";

  if (!claims.length) {
    queueContainer.appendChild(
      el(
        "div",
        { className: "empty-state", style: "padding: 32px 20px;" },
        el("h3", { text: t("admin.queueEmptyTitle") }),
        el("p", { className: "muted", style: "margin: 0;", text: t("admin.queueEmptyBody") })
      )
    );
    return;
  }

  const tbody = el("tbody");

  claims.forEach((claim, index) => {
    const isHead = index === 0;
    const pos = claim.position ?? index + 1;
    const itemHref = withMockParam(`item.html?id=${encodeURIComponent(claim.itemId)}`);

    let actionsCell;
    if (isHead) {
      const approveBtn = el("button", {
        type: "button",
        className: "btn btn-success btn-sm",
        text: t("admin.approve"),
      });
      const rejectBtn = el("button", {
        type: "button",
        className: "btn btn-danger btn-sm",
        text: t("admin.reject"),
      });

      approveBtn.addEventListener("click", () =>
        handleProcessHead(true, claim, [approveBtn, rejectBtn])
      );
      rejectBtn.addEventListener("click", () =>
        handleProcessHead(false, claim, [approveBtn, rejectBtn])
      );

      actionsCell = el(
        "td",
        { "data-label": t("admin.colAction") },
        el("div", { style: "display:flex;gap:8px;flex-wrap:wrap;" }, approveBtn, rejectBtn)
      );
    } else {
      actionsCell = el(
        "td",
        { "data-label": t("admin.colAction") },
        el("span", {
          className: "lock-pill",
          title: t("admin.lockedTip"),
          "aria-label": `${t("admin.locked")}: ${t("admin.lockedTip")}`,
          text: t("admin.locked"),
        })
      );
    }

    const row = el(
      "tr",
      { className: isHead ? "is-head-claim" : "is-locked-claim" },
      el("td", { className: "mono", "data-label": t("admin.colPos"), text: `#${pos}` }),
      el(
        "td",
        { "data-label": t("admin.colClaimer") },
        el("div", { style: "font-weight: 600;", text: claim.claimerName || "Unknown" }),
        el("div", { className: "mono muted", style: "font-size:0.78rem;", text: claim.claimerContact || "" })
      ),
      el(
        "td",
        { "data-label": t("admin.colItem") },
        el("a", {
          href: itemHref,
          className: "mono",
          style: "color: var(--accent-cyan); text-decoration: underline;",
          text: `Item #${claim.itemId}`,
        })
      ),
      el("td", { "data-label": t("admin.colProof"), style: "max-width: 280px;", text: claim.proof || "—" }),
      el("td", { "data-label": t("admin.colStatus") }, createStatusBadge(claim.status || "PENDING")),
      actionsCell
    );

    tbody.appendChild(row);
  });

  const table = el(
    "table",
    { className: "claims-table" },
    el(
      "thead",
      {},
      el(
        "tr",
        {},
        el("th", { text: t("admin.colPos") }),
        el("th", { text: t("admin.colClaimer") }),
        el("th", { text: t("admin.colItem") }),
        el("th", { text: t("admin.colProof") }),
        el("th", { text: t("admin.colStatus") }),
        el("th", { text: t("admin.colAction") })
      )
    ),
    tbody
  );

  queueContainer.appendChild(table);
}

function renderItemsManager() {
  adminItemsContainer.textContent = "";

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.items.filter((item) => {
    if (state.statusFilter && String(item.status).toUpperCase() !== state.statusFilter) {
      return false;
    }
    if (q) {
      const hay = `${item.id} ${item.title || ""} ${item.location || ""} ${item.category || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    adminItemsContainer.appendChild(
      el(
        "div",
        { className: "empty-state", style: "padding: 28px 20px;" },
        el("p", { className: "muted", style: "margin: 0;", text: t("admin.itemsEmpty") })
      )
    );
    return;
  }

  const tbody = el("tbody");

  for (const item of filtered) {
    const cat = normalizeCategory(item.category);
    const href = withMockParam(`item.html?id=${encodeURIComponent(item.id)}`);

    const statusSelect = el(
      "select",
      {
        className: "select status-select",
        "aria-label": `Status for item ${item.id}`,
      },
      ITEM_STATUSES.map((st) =>
        el("option", {
          value: st,
          selected: String(item.status).toUpperCase() === st,
          text: t(`status.${st}`),
        })
      )
    );

    statusSelect.addEventListener("change", async () => {
      const nextStatus = statusSelect.value;
      statusSelect.disabled = true;
      try {
        await updateItem(item.id, { status: nextStatus }, getStoredKey());
        showToast(t("admin.statusUpdated", { id: item.id, status: t(`status.${nextStatus}`) }), "success");
        logActivity("admin.logStatus", { id: item.id, status: nextStatus }, "open");
        await loadDashboard();
      } catch (err) {
        statusSelect.disabled = false;
        showToast(err.message || t("admin.statusUpdateFailed"), "error");
      }
    });

    // Two-click delete confirmation so admins never delete an item by accident
    let confirmArmed = false;
    let armTimer = null;
    const deleteBtn = el("button", {
      type: "button",
      className: "btn btn-danger btn-sm",
      text: t("admin.deleteBtn"),
    });

    deleteBtn.addEventListener("click", async () => {
      if (!confirmArmed) {
        confirmArmed = true;
        deleteBtn.textContent = t("admin.confirmDeleteBtn");
        armTimer = setTimeout(() => {
          confirmArmed = false;
          deleteBtn.textContent = t("admin.deleteBtn");
        }, 3000);
        return;
      }

      clearTimeout(armTimer);
      deleteBtn.disabled = true;
      try {
        await deleteItem(item.id, getStoredKey());
        showToast(t("admin.deletedToast", { id: item.id }), "success");
        logActivity("admin.logDeleted", { id: item.id }, "danger");
        await loadDashboard();
      } catch (err) {
        deleteBtn.disabled = false;
        confirmArmed = false;
        deleteBtn.textContent = t("admin.deleteBtn");
        showToast(err.message || t("admin.deleteFailed"), "error");
      }
    });

    const row = el(
      "tr",
      {},
      el(
        "td",
        { "data-label": t("admin.colTitle") },
        el(
          "div",
          { style: "display:flex;align-items:center;gap:10px;flex-wrap:wrap;" },
          createTypeBadge(item.type),
          el("a", {
            href,
            style: "font-weight: 600; text-decoration: underline;",
            text: item.title || t("common.untitled"),
          }),
          el("span", { className: "mono muted", style: "font-size:0.78rem;", text: `#${item.id}` })
        )
      ),
      el("td", { "data-label": t("admin.colCategory") }, el("span", { className: "category-tag", text: t(`cat.${cat}`) })),
      el("td", { "data-label": t("admin.colLocation"), className: "muted", text: item.location || t("common.campus") }),
      el("td", { "data-label": t("admin.colDate"), className: "mono muted", text: item.date || "—" }),
      el("td", { "data-label": t("admin.colStatus") }, statusSelect),
      el("td", { "data-label": t("admin.colAction") }, deleteBtn)
    );
    tbody.appendChild(row);
  }

  const table = el(
    "table",
    { className: "claims-table" },
    el(
      "thead",
      {},
      el(
        "tr",
        {},
        el("th", { text: t("admin.colTitle") }),
        el("th", { text: t("admin.colCategory") }),
        el("th", { text: t("admin.colLocation") }),
        el("th", { text: t("admin.colDate") }),
        el("th", { text: t("admin.colStatus") }),
        el("th", { text: t("admin.colAction") })
      )
    ),
    tbody
  );

  adminItemsContainer.appendChild(table);
}

async function loadDashboard() {
  const key = getStoredKey();
  if (!key) {
    clearStoredKey();
    return;
  }

  adminErrorSlot.textContent = "";
  authGate.hidden = true;
  adminDashboard.hidden = false;
  refreshBtn.hidden = false;
  clearKeyBtn.hidden = false;
  lockAdminBtn.hidden = false;

  try {
    const [stats, claims, items] = await Promise.all([
      getStats(),
      getPendingClaims(key),
      getItems().catch(() => []),
    ]);
    state.claims = claims;
    state.items = items;

    renderStats(stats);
    renderHeadSpotlight(claims);
    renderClaimsQueue(claims);
    renderLinkedList(claims);
    renderItemsManager();
    renderActivityLog();
  } catch (err) {
    if (err.status === 401) {
      clearStoredKey(t("admin.err401"));
      return;
    }
    renderErrorBanner(adminErrorSlot, err.message || t("admin.loadFailed"), loadDashboard);
  }
}

adminStatusButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.statusFilter = btn.getAttribute("data-admin-status") || "";
    adminStatusButtons.forEach((b) => {
      const active = b === btn;
      b.classList.toggle("is-active", active);
      b.setAttribute("aria-pressed", String(active));
    });
    renderItemsManager();
  });
});

adminItemsSearch.addEventListener("input", () => {
  state.searchQuery = adminItemsSearch.value;
  renderItemsManager();
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  authErrorSlot.textContent = "";
  const key = authInput.value.trim();
  if (!key) {
    renderErrorBanner(authErrorSlot, t("admin.keyRequired"));
    return;
  }
  setStoredKey(key);
  await loadDashboard();
});

function openPwModal() {
  pwModalBanner.textContent = "";
  newAdminKeyInput.value = "";
  pwModal.hidden = false;
  newAdminKeyInput.focus();
}

function closePwModal() {
  pwModal.hidden = true;
}

closePwModalBtn.addEventListener("click", closePwModal);
cancelPwBtn.addEventListener("click", closePwModal);
pwModal.addEventListener("click", (event) => {
  if (event.target === pwModal) closePwModal();
});

pwForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  pwModalBanner.textContent = "";
  const nextKey = newAdminKeyInput.value.trim();
  if (!nextKey) {
    renderErrorBanner(pwModalBanner, t("admin.keyRequired"));
    return;
  }

  savePwBtn.disabled = true;
  try {
    if (isMockMode()) {
      await setMockAdminPassword(nextKey);
    } else {
      // Verify the new X-Admin-Key against the server before replacing the active key
      await getPendingClaims(nextKey);
    }
    setStoredKey(nextKey);
    closePwModal();
    showToast(t("admin.pwSavedToast"), "success");
    logActivity("admin.logPassword", {}, "open");
    await loadDashboard();
  } catch (err) {
    renderErrorBanner(
      pwModalBanner,
      err.status === 401 ? t("admin.pwInvalidToast") : err.message || t("admin.loadFailed")
    );
  } finally {
    savePwBtn.disabled = false;
  }
});

refreshBtn.addEventListener("click", loadDashboard);
clearKeyBtn.addEventListener("click", openPwModal);
lockAdminBtn.addEventListener("click", () => clearStoredKey());

window.addEventListener("lf:langchange", () => {
  if (getStoredKey()) {
    loadDashboard();
  }
});

if (getStoredKey()) {
  loadDashboard();
}
