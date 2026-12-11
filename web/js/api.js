/**
 * API client for the University Lost & Found C++ REST backend.
 * Keeps all fetch calls, response-shape assumptions, and ?mock=1 sample data in one place.
 */

// Uses http://localhost:8080 when opened from a separate local dev server (e.g. :3000/:5500)
// or file://, and uses same-origin "" when served directly by the C++ server (local :8080 or Render).
const DEV_STATIC_PORTS = new Set(["3000", "3001", "5173", "5500", "4173"]);
export const API_BASE =
  typeof window !== "undefined" &&
  window.location &&
  (window.location.protocol === "file:" || DEV_STATIC_PORTS.has(window.location.port))
    ? "http://localhost:8080"
    : "";

// Set to true to always use built-in sample data without a backend, or append ?mock=1 to the URL.
export const USE_MOCK = false;

export function isMockMode() {
  if (USE_MOCK) return true;
  const params = new URLSearchParams(window.location.search);
  return params.get("mock") === "1";
}

/* ==========================================================================
   Defensive Response Normalization
   All backend shape assumptions live here so they are easy to adjust later.
   ========================================================================== */

function normalizeItemsResponse(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  return [];
}

function normalizeItemResponse(data) {
  if (data && data.item && typeof data.item === "object") return data.item;
  return data;
}

function normalizeMatchesResponse(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.matches)) return data.matches;
  return [];
}

function normalizeClaimsResponse(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.claims)) return data.claims;
  return [];
}

function normalizeStatsResponse(data) {
  const safe = data && typeof data === "object" ? data : {};
  const stats = {
    lost: Number(safe.lost ?? 0),
    found: Number(safe.found ?? 0),
    matched: Number(safe.matched ?? 0),
    returned: Number(safe.returned ?? 0),
    pending: Number(safe.pending ?? safe.pendingClaims ?? 0),
  };

  // Only include loadFactor when the backend actually provides a valid number.
  if (typeof safe.loadFactor === "number" && Number.isFinite(safe.loadFactor)) {
    stats.loadFactor = safe.loadFactor;
  }
  return stats;
}

/* ==========================================================================
   Core Fetch Wrapper
   ========================================================================== */

export async function api(path, method = "GET", body = null, extraHeaders = {}) {
  if (isMockMode()) {
    return handleMockRequest(path, method, body, extraHeaders);
  }

  const headers = {
    Accept: "application/json",
    ...extraHeaders,
  };

  const options = { method, headers };

  if (body !== null && method !== "GET" && method !== "HEAD") {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, options);
  } catch (networkErr) {
    const err = new Error("Unable to reach the Lost & Found server. Check that the backend is running.");
    err.status = 0;
    err.cause = networkErr;
    throw err;
  }

  let data = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await response.json().catch(() => null);
  } else {
    const text = await response.text().catch(() => "");
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = { message: text };
      }
    }
  }

  if (!response.ok) {
    const msg =
      (data && (data.error || data.message)) ||
      `Request failed with status ${response.status}`;
    const err = new Error(msg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

/* ==========================================================================
   Public Endpoint Helpers
   ========================================================================== */

export async function getItems(filters = {}) {
  const params = new URLSearchParams();
  if (filters.type) params.set("type", filters.type);
  if (filters.category) params.set("category", filters.category);
  if (filters.status) params.set("status", filters.status);
  const query = params.toString();
  const data = await api(`/api/items${query ? `?${query}` : ""}`);
  return normalizeItemsResponse(data);
}

export async function searchItems(q) {
  const params = new URLSearchParams();
  params.set("q", q || "");
  const data = await api(`/api/search?${params.toString()}`);
  return normalizeItemsResponse(data);
}

export async function getItem(id) {
  const data = await api(`/api/items/${encodeURIComponent(id)}`);
  return normalizeItemResponse(data);
}

export async function createItem(itemData) {
  return api("/api/items", "POST", itemData);
}

export async function updateItem(id, itemData, adminKey = "") {
  const headers = adminKey ? { "X-Admin-Key": adminKey } : {};
  return api(`/api/items/${encodeURIComponent(id)}`, "PUT", itemData, headers);
}

export async function deleteItem(id, adminKey = "") {
  const headers = adminKey ? { "X-Admin-Key": adminKey } : {};
  return api(`/api/items/${encodeURIComponent(id)}`, "DELETE", null, headers);
}

export async function getMatches(id) {
  const data = await api(`/api/items/${encodeURIComponent(id)}/matches`);
  return normalizeMatchesResponse(data);
}

export async function createClaim(claimData) {
  return api("/api/claims", "POST", claimData);
}

export async function getPendingClaims(adminKey) {
  const headers = adminKey ? { "X-Admin-Key": adminKey } : {};
  const data = await api("/api/claims/pending", "GET", null, headers);
  return normalizeClaimsResponse(data);
}

export async function processClaim(approve, adminKey) {
  const headers = adminKey ? { "X-Admin-Key": adminKey } : {};
  return api("/api/claims/process", "POST", { approve: Boolean(approve) }, headers);
}

export async function setMockAdminPassword(newKey) {
  if (!isMockMode()) return { ok: true };
  return api("/api/admin/password", "POST", { adminKey: newKey });
}

export async function getStats() {
  const data = await api("/api/stats");
  return normalizeStatsResponse(data);
}

/* ==========================================================================
   Mock Mode Data & Handler (?mock=1 or USE_MOCK = true)
   Keeps sample data in sessionStorage during the tab session so multi-page
   demos (report -> item -> admin) reflect changes cleanly.
   ========================================================================== */

const MOCK_STORAGE_KEY = "lf_mock_state_v1";

function createInitialMockState() {
  return {
    fixedAdminKey: null,
    nextItemId: 43,
    nextClaimId: 6,
    items: [
      {
        id: 42,
        type: "LOST",
        status: "MATCHED",
        title: "Black leather wallet",
        description: "Contains student ID card, metro pass, and a library card.",
        category: "wallet",
        location: "building b",
        date: "2026-11-24",
        keywords: ["black", "leather", "wallet", "student", "card"],
      },
      {
        id: 17,
        type: "FOUND",
        status: "MATCHED",
        title: "Dark bifold wallet near Building B",
        description: "Found on the second-floor bench outside lecture hall B2.",
        category: "wallet",
        location: "building b",
        date: "2026-11-24",
        keywords: ["dark", "wallet", "bifold", "building", "card"],
      },
      {
        id: 24,
        type: "FOUND",
        status: "OPEN",
        title: "Brown cardholder wallet",
        description: "Slim leather cardholder handed in at the engineering lobby.",
        category: "wallet",
        location: "engineering hall",
        date: "2026-11-22",
        keywords: ["brown", "wallet", "cardholder", "leather"],
      },
      {
        id: 31,
        type: "LOST",
        status: "OPEN",
        title: "Silver keychain with blue lanyard",
        description: "Three brass keys and a lab locker fob on a blue campus lanyard.",
        category: "keys",
        location: "central library",
        date: "2026-11-25",
        keywords: ["silver", "keys", "lanyard", "blue", "lab"],
      },
      {
        id: 33,
        type: "FOUND",
        status: "CLAIMED",
        title: "iPhone 14 in clear MagSafe case",
        description: "Left on a study table near the quiet reading room windows.",
        category: "phone",
        location: "central library",
        date: "2026-11-23",
        keywords: ["iphone", "phone", "clear", "case", "library"],
      },
      {
        id: 35,
        type: "LOST",
        status: "OPEN",
        title: "Navy canvas laptop backpack",
        description: "15-inch backpack with a physics notebook and silver charger inside.",
        category: "backpack",
        location: "student union",
        date: "2026-11-21",
        keywords: ["navy", "backpack", "laptop", "notebook"],
      },
      {
        id: 37,
        type: "FOUND",
        status: "RETURNED",
        title: "Matte black insulated water bottle",
        description: "750ml stainless bottle with a small mountain sticker on the side.",
        category: "bottle",
        location: "sports complex",
        date: "2026-11-19",
        keywords: ["black", "bottle", "insulated", "sticker"],
      },
      {
        id: 39,
        type: "FOUND",
        status: "OPEN",
        title: "Tortoiseshell reading glasses",
        description: "Found inside a dark grey hard case near Cafeteria West.",
        category: "glasses",
        location: "cafeteria west",
        date: "2026-11-26",
        keywords: ["glasses", "tortoiseshell", "case", "cafeteria"],
      },
      {
        id: 40,
        type: "LOST",
        status: "OPEN",
        title: "TI-84 graphing calculator",
        description: "Black protective cover with initials M.K. written on the back.",
        category: "other",
        location: "math annex",
        date: "2026-11-25",
        keywords: ["calculator", "ti-84", "black", "math"],
      },
    ],
    matchesByItemId: {
      42: [
        { itemId: 17, score: 88 },
        { itemId: 24, score: 67 },
        { itemId: 35, score: 54 },
      ],
      17: [
        { itemId: 42, score: 88 },
      ],
      24: [
        { itemId: 42, score: 67 },
      ],
    },
    claims: [
      {
        id: 3,
        itemId: 17,
        claimerName: "Ahmed Hassan",
        claimerContact: "01012345678",
        proof: "Student ID inside ends with 4821 and blue metro pass.",
        status: "PENDING",
      },
      {
        id: 4,
        itemId: 33,
        claimerName: "Sara Mahmoud",
        claimerContact: "01198765432",
        proof: "Lock screen photo is a golden retriever and battery is ~40%.",
        status: "PENDING",
      },
      {
        id: 5,
        itemId: 39,
        claimerName: "Omar Adel",
        claimerContact: "01234567890",
        proof: "Small scratch on the right hinge; cloth inside says Optics Lab.",
        status: "PENDING",
      },
    ],
  };
}

function loadMockState() {
  try {
    const raw = sessionStorage.getItem(MOCK_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore storage errors and fall back to initial state
  }
  const initial = createInitialMockState();
  saveMockState(initial);
  return initial;
}

function saveMockState(state) {
  try {
    sessionStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function makeHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function requireMockAdminKey(headers, state) {
  const key = headers["X-Admin-Key"] || headers["x-admin-key"] || "";
  if (state.fixedAdminKey) {
    if (key !== state.fixedAdminKey) {
      throw makeHttpError(401, "Invalid or missing admin key.");
    }
    return;
  }
  if (!key || key === "wrong") {
    throw makeHttpError(401, "Invalid or missing admin key.");
  }
}

async function handleMockRequest(path, method, body, extraHeaders) {
  // Small artificial delay so loading skeletons and button states are observable
  await new Promise((resolve) => setTimeout(resolve, 180));

  const state = loadMockState();
  const [pathname, queryString = ""] = path.split("?");
  const params = new URLSearchParams(queryString);

  // GET /api/stats
  if (pathname === "/api/stats" && method === "GET") {
    return {
      lost: state.items.filter((i) => i.type === "LOST").length,
      found: state.items.filter((i) => i.type === "FOUND").length,
      matched: state.items.filter((i) => i.status === "MATCHED").length,
      returned: state.items.filter((i) => i.status === "RETURNED").length,
      pending: state.claims.filter((c) => c.status === "PENDING").length,
      loadFactor: Number((state.items.length / 19).toFixed(2)),
    };
  }

  // GET /api/items
  if (pathname === "/api/items" && method === "GET") {
    const type = (params.get("type") || "").toUpperCase();
    const category = (params.get("category") || "").toLowerCase();
    const status = (params.get("status") || "").toUpperCase();

    return state.items.filter((item) => {
      if (type && item.type !== type) return false;
      if (category && item.category !== category) return false;
      if (status && item.status !== status) return false;
      return true;
    });
  }

  // POST /api/items
  if (pathname === "/api/items" && method === "POST") {
    const newId = state.nextItemId++;
    const title = String(body?.title || "").trim();
    const description = String(body?.description || "").trim();
    const category = String(body?.category || "other").toLowerCase();
    const location = String(body?.location || "").trim().toLowerCase();
    const type = String(body?.type || "LOST").toUpperCase();
    const words = `${title} ${description} ${category}`
      .toLowerCase()
      .split(/[^a-z0-9-]+/)
      .filter((w) => w.length > 2)
      .slice(0, 6);

    const imageData = typeof body?.imageData === "string" && body.imageData.startsWith("data:image/")
      ? body.imageData
      : "";

    const createdItem = {
      id: newId,
      type,
      status: "OPEN",
      title,
      description,
      category,
      location,
      date: body?.date || "2026-11-26",
      keywords: words,
      imageUrl: imageData,
    };

    // Sample pre-canned mock matches so the right-hand results panel can be demoed
    const oppositeType = type === "LOST" ? "FOUND" : "LOST";
    const sameCategory = state.items.filter(
      (i) => i.category === category && i.type === oppositeType
    );
    const sampleScores = [88, 67, 54];
    const matches = sameCategory.slice(0, 3).map((m, idx) => ({
      itemId: m.id,
      score: sampleScores[idx] || 52,
    }));

    if (matches.length > 0) {
      createdItem.status = "MATCHED";
      state.matchesByItemId[newId] = matches;
    }

    state.items.unshift(createdItem);
    saveMockState(state);

    return { item: createdItem, matches };
  }

  // GET /api/search?q=
  if (pathname === "/api/search" && method === "GET") {
    const q = (params.get("q") || "").trim().toLowerCase();
    if (!q) return state.items;
    const terms = q.split(/\s+/).filter(Boolean);
    return state.items.filter((item) => {
      const haystack = `${item.title} ${item.description} ${item.category} ${item.location} ${(item.keywords || []).join(" ")}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
  }

  // GET /api/items/{id}/matches
  const matchesMatch = pathname.match(/^\/api\/items\/(\d+)\/matches$/);
  if (matchesMatch && method === "GET") {
    const id = Number(matchesMatch[1]);
    const item = state.items.find((i) => i.id === id);
    if (!item) throw makeHttpError(404, "Item not found.");
    const list = state.matchesByItemId[id] || [];
    return [...list].sort((a, b) => b.score - a.score);
  }

  // GET /api/items/{id}
  const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
  if (itemMatch && method === "GET") {
    const id = Number(itemMatch[1]);
    const item = state.items.find((i) => i.id === id);
    if (!item) throw makeHttpError(404, "Item not found.");
    return item;
  }

  // PUT /api/items/{id}
  if (itemMatch && method === "PUT") {
    const id = Number(itemMatch[1]);
    const item = state.items.find((i) => i.id === id);
    if (!item) throw makeHttpError(404, "Item not found.");
    if (body && typeof body === "object") {
      if (body.status) item.status = String(body.status).toUpperCase();
      if (body.title) item.title = String(body.title).trim();
      if (body.location) item.location = String(body.location).trim().toLowerCase();
      if (body.description) item.description = String(body.description).trim();
    }
    saveMockState(state);
    return { item };
  }

  // DELETE /api/items/{id}
  if (itemMatch && method === "DELETE") {
    const id = Number(itemMatch[1]);
    const idx = state.items.findIndex((i) => i.id === id);
    if (idx === -1) throw makeHttpError(404, "Item not found.");
    const [removed] = state.items.splice(idx, 1);
    state.claims = state.claims.filter((c) => c.itemId !== id);
    delete state.matchesByItemId[id];
    saveMockState(state);
    return { deleted: true, id: removed.id };
  }

  // POST /api/claims
  if (pathname === "/api/claims" && method === "POST") {
    const itemId = Number(body?.itemId);
    const item = state.items.find((i) => i.id === itemId);
    if (!item) throw makeHttpError(404, "Item not found.");
    if (item.status === "CLAIMED" || item.status === "RETURNED") {
      throw makeHttpError(400, "This item has already been claimed or returned.");
    }

    const pendingCount = state.claims.filter((c) => c.status === "PENDING").length;
    const claim = {
      id: state.nextClaimId++,
      itemId,
      claimerName: String(body?.claimerName || "").trim(),
      claimerContact: String(body?.claimerContact || "").trim(),
      proof: String(body?.proof || "").trim(),
      status: "PENDING",
      position: pendingCount + 1,
    };
    state.claims.push(claim);
    saveMockState(state);
    return { claim };
  }

  // POST /api/admin/password (mock-only helper to fix a custom admin password)
  if (pathname === "/api/admin/password" && method === "POST") {
    const nextKey = String(body?.adminKey || "").trim();
    if (!nextKey) throw makeHttpError(400, "Admin key cannot be empty.");
    state.fixedAdminKey = nextKey;
    saveMockState(state);
    return { ok: true };
  }

  // GET /api/claims/pending
  if (pathname === "/api/claims/pending" && method === "GET") {
    requireMockAdminKey(extraHeaders, state);
    return state.claims
      .filter((c) => c.status === "PENDING")
      .map((c, index) => ({ ...c, position: index + 1 }));
  }

  // POST /api/claims/process
  if (pathname === "/api/claims/process" && method === "POST") {
    requireMockAdminKey(extraHeaders, state);
    const headIndex = state.claims.findIndex((c) => c.status === "PENDING");
    if (headIndex === -1) {
      throw makeHttpError(400, "There are no pending claims to process.");
    }

    const approve = Boolean(body?.approve);
    const claim = state.claims[headIndex];
    claim.status = approve ? "APPROVED" : "REJECTED";

    const item = state.items.find((i) => i.id === claim.itemId);
    if (item && approve) {
      item.status = "RETURNED";
    }

    saveMockState(state);
    return {
      claim: { id: claim.id, status: claim.status },
      item: item ? { id: item.id, status: item.status } : null,
    };
  }

  throw makeHttpError(404, `Mock route not implemented: ${method} ${pathname}`);
}
