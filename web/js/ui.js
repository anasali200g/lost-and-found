/**
 * Shared UI helpers for Lost & Found.
 * All server-provided text is inserted with textContent (never innerHTML).
 */

import { API_BASE, isMockMode } from "./api.js";
import { applyTranslations, t, toggleLang } from "./i18n.js";

export const CATEGORIES = [
  "wallet",
  "keys",
  "phone",
  "backpack",
  "bottle",
  "glasses",
  "other",
];

// Category-to-local-photo map. Missing files gracefully fall back to gradient + SVG icon.
export const CATEGORY_IMAGES = {
  backpack: "img/backpack.jpg",
  wallet: "img/wallet.jpg",
  keys: "img/keys.jpg",
  phone: "img/phone.jpg",
  bottle: "img/bottle.jpg",
  glasses: "img/glasses.jpg",
  other: "img/other.jpg",
};

// Static trusted SVG path snippets per category (never built from user input).
const CATEGORY_SVG_PATHS = {
  wallet:
    '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.2"/>',
  keys:
    '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M11 12l8.5-8.5M16 7l3 3M13.5 9.5l2.5 2.5"/>',
  phone:
    '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 5.5h3M11.5 18.5h1"/>',
  backpack:
    '<path d="M7 8a5 5 0 0 1 10 0v11a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V8Z"/><path d="M9.5 8V5.5a2.5 2.5 0 0 1 5 0V8M7 13h10M10 13v3"/>',
  bottle:
    '<path d="M10 3h4v3l2 2.5V19a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8.5L10 6V3Z"/><path d="M8 12h8"/>',
  glasses:
    '<circle cx="6.5" cy="14" r="3.5"/><circle cx="17.5" cy="14" r="3.5"/><path d="M10 14h4M3 14l1.5-5.5M21 14l-1.5-5.5"/>',
  other:
    '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
};

/**
 * Safely creates a DOM element. Plain string/number children are added via textContent.
 */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "className") {
      node.className = value;
    } else if (key === "text") {
      node.textContent = String(value);
    } else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (value === true) {
      node.setAttribute(key, "");
    } else {
      node.setAttribute(key, String(value));
    }
  }

  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (child instanceof Node) {
      node.appendChild(child);
    } else {
      node.appendChild(document.createTextNode(String(child)));
    }
  }
  return node;
}

/**
 * Keeps ?mock=1 on internal navigation links when mock mode is enabled via URL.
 */
export function withMockParam(url) {
  const params = new URLSearchParams(window.location.search);
  if (params.get("mock") !== "1") return url;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}mock=1`;
}

const SPLASH_SEEN_KEY = "lf_uni_splash_seen_v7";

/**
 * Displays the Innovation University splash screen once per browser session:
 * a cyan/violet laser beam scans across the logo, shattering pixels into
 * glowing particles that curve and converge into the hero badge.
 */
export function showUniversitySplash() {
  try {
    if (sessionStorage.getItem(SPLASH_SEEN_KEY) === "1") return;
    sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
  } catch {
    // Proceed without storage persistence if blocked
  }

  const targetBadge =
    document.querySelector(".hero-uni-badge") || document.querySelector(".brand-mark");
  const heroBadge = document.querySelector(".hero-uni-badge");
  if (heroBadge) {
    heroBadge.classList.add("is-waiting");
  }

  const revealHeroBadge = () => {
    if (!heroBadge) return;
    heroBadge.classList.remove("is-waiting");
    heroBadge.classList.add("is-arrived");
  };

  const backdrop = el("div", { className: "uni-splash-backdrop" });
  const logoImg = el("img", {
    src: "img/university-logo.jpg",
    alt: "Innovation University",
    className: "uni-splash-img",
  });

  const splash = el(
    "div",
    {
      className: "uni-splash",
      role: "status",
      "aria-label": "Innovation University",
    },
    backdrop,
    el("div", { className: "uni-splash-inner" }, logoImg)
  );

  let started = false;
  let finished = false;

  const finishSplash = () => {
    if (finished) return;
    finished = true;
    revealHeroBadge();
    splash.remove();
  };

  const fallbackFadeOut = () => {
    splash.classList.add("is-shattering");
    setTimeout(finishSplash, 1400);
  };

  const startLaserAndShatter = () => {
    if (started) return;
    started = true;

    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reducedMotion || !logoImg.complete || logoImg.naturalWidth === 0) {
      fallbackFadeOut();
      return;
    }

    const rect = logoImg.getBoundingClientRect();
    const width = window.innerWidth;
    const height = window.innerHeight;
    if (rect.width < 10 || rect.height < 10) {
      fallbackFadeOut();
      return;
    }

    // Target center: hero glowing circle (or navbar brand mark on subpages)
    let targetX = width * 0.5;
    let targetY = 60;
    if (targetBadge) {
      const tRect = targetBadge.getBoundingClientRect();
      if (tRect.width > 0 && tRect.height > 0) {
        targetX = tRect.left + tRect.width / 2;
        targetY = tRect.top + tRect.height / 2;
      }
    }

    const canvas = document.createElement("canvas");
    canvas.className = "uni-splash-canvas";
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      fallbackFadeOut();
      return;
    }

    const particles = [];
    try {
      const offscreen = document.createElement("canvas");
      offscreen.width = Math.round(rect.width);
      offscreen.height = Math.round(rect.height);
      const offCtx = offscreen.getContext("2d");
      offCtx.drawImage(logoImg, 0, 0, offscreen.width, offscreen.height);

      const imgData = offCtx.getImageData(0, 0, offscreen.width, offscreen.height).data;
      const step = 6;
      const scanDuration = 1050; // Laser sweep duration in ms

      for (let py = 0; py < offscreen.height; py += step) {
        for (let px = 0; px < offscreen.width; px += step) {
          const idx = (py * offscreen.width + px) * 4;
          const r = imgData[idx];
          const g = imgData[idx + 1];
          const b = imgData[idx + 2];
          const a = imgData[idx + 3];

          if (a < 80 || (r > 235 && g > 235 && b > 235)) continue;

          const startX = rect.left + px;
          const startY = rect.top + py;
          const progressX = px / offscreen.width;
          const scatterAngle = (Math.random() - 0.5) * Math.PI * 1.4;
          const scatterDist = 28 + Math.random() * 68;

          particles.push({
            startX,
            startY,
            midX: startX + Math.cos(scatterAngle) * scatterDist,
            midY: startY + Math.sin(scatterAngle) * scatterDist - 18,
            size: 3 + Math.random() * 3.5,
            baseColor: `rgb(${r},${g},${b})`,
            glowColor: Math.random() > 0.45 ? "#22D3EE" : "#8B5CF6",
            triggerMs: progressX * scanDuration,
            flightMs: 1450 + Math.random() * 550,
            rotSpeed: (Math.random() - 0.5) * 0.16,
          });
        }
      }
    } catch {
      fallbackFadeOut();
      return;
    }

    if (particles.length === 0) {
      fallbackFadeOut();
      return;
    }

    splash.appendChild(canvas);
    splash.classList.add("is-shattering");

    const scanDuration = 1050;
    const totalEndMs = scanDuration + 2150;
    const startTime = performance.now();
    let badgeRevealed = false;

    const easeInOutCubic = (x) =>
      x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;

    const tick = (now) => {
      if (finished) return;
      const elapsed = now - startTime;
      ctx.clearRect(0, 0, width, height);

      // Reveal the hero badge right as the main particle wave lands on it
      if (!badgeRevealed && elapsed > scanDuration + 1250) {
        badgeRevealed = true;
        revealHeroBadge();
      }

      // Draw particles
      for (const p of particles) {
        if (elapsed < p.triggerMs) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = p.baseColor;
          ctx.fillRect(p.startX, p.startY, p.size, p.size);
          continue;
        }

        const localT = (elapsed - p.triggerMs) / p.flightMs;
        if (localT >= 1) continue;

        // Quadratic Bezier path: start -> mid scatter -> converge into hero circle
        const t = easeInOutCubic(localT);
        const inv = 1 - t;
        const x = inv * inv * p.startX + 2 * inv * t * p.midX + t * t * targetX;
        const y = inv * inv * p.startY + 2 * inv * t * p.midY + t * t * targetY;

        // Switch from logo color to glowing cyan/violet energy as it flies into the hero
        const isEnergized = localT > 0.22;
        const alpha = localT < 0.78 ? 1 : 1 - (localT - 0.78) / 0.22;
        const size = p.size * (localT < 0.5 ? 1.15 : 1 - (localT - 0.5) * 1.1);

        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.translate(x, y);
        ctx.rotate(localT * 6 * p.rotSpeed);
        ctx.fillStyle = isEnergized ? p.glowColor : p.baseColor;
        if (isEnergized) {
          ctx.shadowColor = p.glowColor;
          ctx.shadowBlur = 8;
        }
        ctx.fillRect(-size / 2, -size / 2, Math.max(1.2, size), Math.max(1.2, size));
        ctx.restore();
      }

      // Draw cyan/violet vertical laser scan beam sweeping left -> right across logo
      if (elapsed <= scanDuration + 120) {
        const beamP = Math.min(1, elapsed / scanDuration);
        const beamX = rect.left + beamP * rect.width;
        const beamAlpha = elapsed > scanDuration ? 1 - (elapsed - scanDuration) / 120 : 1;

        ctx.save();
        ctx.globalAlpha = Math.max(0, beamAlpha);
        const beamGrad = ctx.createLinearGradient(beamX - 24, 0, beamX + 24, 0);
        beamGrad.addColorStop(0, "rgba(139, 92, 246, 0)");
        beamGrad.addColorStop(0.45, "rgba(139, 92, 246, 0.55)");
        beamGrad.addColorStop(0.5, "rgba(34, 211, 238, 0.95)");
        beamGrad.addColorStop(0.55, "rgba(139, 92, 246, 0.55)");
        beamGrad.addColorStop(1, "rgba(34, 211, 238, 0)");
        ctx.fillStyle = beamGrad;
        ctx.fillRect(beamX - 24, rect.top - 24, 48, rect.height + 48);

        ctx.strokeStyle = "#22D3EE";
        ctx.lineWidth = 2.5;
        ctx.shadowColor = "#22D3EE";
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(beamX, rect.top - 22);
        ctx.lineTo(beamX, rect.bottom + 22);
        ctx.stroke();
        ctx.restore();
      }

      if (elapsed < totalEndMs) {
        requestAnimationFrame(tick);
      } else {
        finishSplash();
      }
    };

    requestAnimationFrame(tick);
  };

  splash.addEventListener("click", () => {
    if (!started) {
      startLaserAndShatter();
    } else {
      finishSplash();
    }
  });

  document.body.appendChild(splash);
  setTimeout(startLaserAndShatter, 900);
}

const BOTTOM_NAV_ICONS = {
  home: '<path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V9.5"/>',
  report: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  admin: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 9.8C8 19.3 5 15.5 5 11V6l7-3Z"/><path d="M9.5 12l1.8 1.8L15 10"/>',
};

function makeInlineSvg(paths, size = 18) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = paths;
  return svg;
}

function renderMobileBottomNav(activePage) {
  if (document.querySelector(".mobile-bottom-nav")) return;
  const items = [
    { page: "home", href: "index.html", i18n: "nav.home" },
    { page: "report", href: "report.html", i18n: "nav.report" },
    { page: "admin", href: "admin.html", i18n: "nav.admin" },
  ];

  const bar = el(
    "nav",
    { className: "mobile-bottom-nav", "aria-label": "Mobile quick navigation" },
    items.map((item) => {
      const link = el(
        "a",
        {
          className: `bottom-nav-item ${item.page === activePage ? "is-active" : ""}`,
          href: withMockParam(item.href),
          "aria-current": item.page === activePage ? "page" : null,
        },
        makeInlineSvg(BOTTOM_NAV_ICONS[item.page], 20),
        el("span", { "data-i18n": item.i18n, text: t(item.i18n) })
      );
      return link;
    })
  );

  document.body.appendChild(bar);
}

function enhanceCategoryChips() {
  const chips = document.querySelectorAll("#category-chips .chip[data-cat-filter]");
  if (!chips.length) return;

  const allIcon = '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>';

  chips.forEach((chip) => {
    if (chip.querySelector("svg")) return;
    const cat = chip.getAttribute("data-cat-filter") || "";
    const i18nKey = chip.getAttribute("data-i18n");
    const labelText = chip.textContent.trim();

    chip.removeAttribute("data-i18n");
    chip.textContent = "";

    const iconPaths = cat ? CATEGORY_SVG_PATHS[cat] || CATEGORY_SVG_PATHS.other : allIcon;
    const labelSpan = el("span", { "data-i18n": i18nKey, text: labelText });
    chip.append(makeInlineSvg(iconPaths, 15), labelSpan);
  });
}

/**
 * Sets up the shared navbar active state, mobile menu toggle, bottom app bar,
 * category chip icons, and language translations.
 */
export function initNavbar(activePage) {
  showUniversitySplash();
  const navLinks = document.querySelectorAll("[data-nav-page]");
  navLinks.forEach((link) => {
    const page = link.getAttribute("data-nav-page");
    if (page === activePage) {
      link.classList.add("is-active");
      link.setAttribute("aria-current", "page");
    }
    const href = link.getAttribute("href");
    if (href) {
      link.setAttribute("href", withMockParam(href));
    }
  });

  // Preserve ?mock=1 on any other internal nav CTAs/brand links
  document.querySelectorAll("[data-preserve-mock]").forEach((link) => {
    const href = link.getAttribute("href");
    if (href) link.setAttribute("href", withMockParam(href));
  });

  document.querySelectorAll("[data-lang-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      toggleLang();
    });
  });

  enhanceCategoryChips();
  renderMobileBottomNav(activePage);
  applyTranslations();

  const toggleBtn = document.getElementById("nav-toggle");
  const mobileMenu = document.getElementById("mobile-menu");
  if (toggleBtn && mobileMenu) {
    toggleBtn.addEventListener("click", () => {
      const expanded = toggleBtn.getAttribute("aria-expanded") === "true";
      toggleBtn.setAttribute("aria-expanded", String(!expanded));
      mobileMenu.classList.toggle("is-open", !expanded);
    });
  }
}

export function normalizeCategory(category) {
  const cat = String(category || "other").toLowerCase();
  return CATEGORIES.includes(cat) ? cat : "other";
}

// Detailed studio-lit vector scenes used when backpack.jpg or glasses.jpg is missing.
const CATEGORY_SCENES = {
  backpack: `
    <defs>
      <radialGradient id="bp-glow" cx="50%" cy="38%" r="55%">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.28"/>
        <stop offset="55%" stop-color="#1e3a8a" stop-opacity="0.2"/>
        <stop offset="100%" stop-color="#0a0e1a" stop-opacity="0.98"/>
      </radialGradient>
      <linearGradient id="bp-body" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#334155"/>
        <stop offset="50%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
      <linearGradient id="bp-pocket" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#273449"/>
        <stop offset="100%" stop-color="#0b1120"/>
      </linearGradient>
      <linearGradient id="bp-desk" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#090d16"/>
      </linearGradient>
    </defs>
    <rect width="320" height="200" fill="url(#bp-glow)"/>
    <rect y="146" width="320" height="54" fill="url(#bp-desk)"/>
    <ellipse cx="160" cy="154" rx="68" ry="11" fill="#000000" opacity="0.55"/>
    <path d="M138 42 C138 26, 182 26, 182 42" fill="none" stroke="#475569" stroke-width="6" stroke-linecap="round"/>
    <path d="M110 72 C110 42, 210 42, 210 72 L218 140 C219 150, 210 156, 200 156 L120 156 C110 156, 101 150, 102 140 Z" fill="url(#bp-body)" stroke="#64748b" stroke-opacity="0.45" stroke-width="1.5"/>
    <path d="M116 66 C134 52, 186 52, 204 66" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round"/>
    <rect x="122" y="96" width="76" height="48" rx="10" fill="url(#bp-pocket)" stroke="#475569" stroke-opacity="0.5" stroke-width="1.2"/>
    <line x1="128" y1="108" x2="192" y2="108" stroke="#94a3b8" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="3 3"/>
    <rect x="155" y="105" width="10" height="6" rx="2" fill="#cbd5e1" opacity="0.7"/>
    <rect x="151" y="72" width="18" height="10" rx="3" fill="#7c2d12" stroke="#f59e0b" stroke-opacity="0.4" stroke-width="1"/>
  `,
  glasses: `
    <defs>
      <radialGradient id="gl-glow" cx="50%" cy="35%" r="60%">
        <stop offset="0%" stop-color="#a855f7" stop-opacity="0.22"/>
        <stop offset="55%" stop-color="#1e293b" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#0a0e1a" stop-opacity="0.98"/>
      </radialGradient>
      <linearGradient id="gl-desk" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#251e1a"/>
        <stop offset="100%" stop-color="#0c0a0d"/>
      </linearGradient>
      <linearGradient id="gl-frame" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#d97706"/>
        <stop offset="50%" stop-color="#78350f"/>
        <stop offset="100%" stop-color="#451a03"/>
      </linearGradient>
      <linearGradient id="gl-lens" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.28"/>
        <stop offset="50%" stop-color="#38bdf8" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#0f172a" stop-opacity="0.45"/>
      </linearGradient>
      <linearGradient id="gl-case" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#334155"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>
    </defs>
    <rect width="320" height="200" fill="url(#gl-glow)"/>
    <rect y="132" width="320" height="68" fill="url(#gl-desk)"/>
    <ellipse cx="218" cy="144" rx="58" ry="12" fill="#000000" opacity="0.5"/>
    <rect x="165" y="114" width="106" height="32" rx="14" fill="url(#gl-case)" stroke="#64748b" stroke-opacity="0.4" stroke-width="1.2"/>
    <ellipse cx="132" cy="148" rx="76" ry="10" fill="#000000" opacity="0.55"/>
    <path d="M84 94 L118 68" stroke="#78350f" stroke-width="4.5" stroke-linecap="round"/>
    <path d="M180 94 L204 68" stroke="#78350f" stroke-width="4.5" stroke-linecap="round"/>
    <rect x="74" y="92" width="52" height="40" rx="14" fill="url(#gl-lens)" stroke="url(#gl-frame)" stroke-width="5.5"/>
    <rect x="140" y="92" width="52" height="40" rx="14" fill="url(#gl-lens)" stroke="url(#gl-frame)" stroke-width="5.5"/>
    <path d="M126 106 Q133 98 140 106" fill="none" stroke="url(#gl-frame)" stroke-width="5" stroke-linecap="round"/>
    <path d="M84 100 L98 100 L86 118 Z" fill="#ffffff" opacity="0.2"/>
    <path d="M150 100 L164 100 L152 118 Z" fill="#ffffff" opacity="0.2"/>
  `,
};

/**
 * Builds the item visual container: gradient + inline SVG fallback underneath,
 * and local photo on top (automatically removed if web/img/<category>.jpg is missing).
 */
export function createCategoryVisual(category, altText, imageUrl = "") {
  const cat = normalizeCategory(category);
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");

  if (CATEGORY_SCENES[cat]) {
    svg.setAttribute("viewBox", "0 0 320 200");
    svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
    svg.setAttribute("class", "media-fallback-scene");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = CATEGORY_SCENES[cat];
  } else {
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "#F1F5F9");
    svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = CATEGORY_SVG_PATHS[cat] || CATEGORY_SVG_PATHS.other;
  }

  const fallback = el("div", { className: `media-fallback cat-bg-${cat}` }, svg);
  const wrapper = el("div", { style: "width:100%;height:100%;position:relative;" }, fallback);

  const fallbackSrc = CATEGORY_IMAGES[cat] || CATEGORY_IMAGES.other;
  const customSrc = imageUrl
    ? (imageUrl.startsWith("data:") || imageUrl.startsWith("http") ? imageUrl : `${API_BASE}${imageUrl}`)
    : "";

  const img = el("img", {
    src: customSrc || fallbackSrc,
    alt: altText || `${cat} item photo`,
    loading: "lazy",
    style: "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;",
  });

  let triedFallback = !customSrc;
  img.addEventListener("error", () => {
    if (!triedFallback) {
      triedFallback = true;
      img.src = fallbackSrc;
      return;
    }
    img.remove();
  });

  wrapper.appendChild(img);
  return wrapper;
}

export function createTypeBadge(type) {
  const upper = String(type || "LOST").toUpperCase();
  const cls = upper === "FOUND" ? "badge badge-found" : "badge badge-lost";
  return el("span", { className: cls, text: t(`type.${upper}`) });
}

export function createStatusBadge(status) {
  const upper = String(status || "OPEN").toUpperCase();
  const map = {
    OPEN: "badge-open",
    MATCHED: "badge-matched",
    CLAIMED: "badge-claimed",
    RETURNED: "badge-returned",
    PENDING: "badge-pending",
    APPROVED: "badge-returned",
    REJECTED: "badge-lost",
  };
  const cls = `badge ${map[upper] || "badge-open"}`;
  return el("span", { className: cls, text: t(`status.${upper}`) });
}

let ringGradientCounter = 0;

/**
 * Circular SVG progress ring displaying a backend-computed match score (0..100).
 */
export function createScoreRing(score, size = "md") {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;
  const gradId = `score-grad-${++ringGradientCounter}`;

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 60 60");
  svg.setAttribute("aria-label", `Match score ${clamped}%`);

  const defs = document.createElementNS(svgNS, "defs");
  const grad = document.createElementNS(svgNS, "linearGradient");
  grad.setAttribute("id", gradId);
  grad.setAttribute("x1", "0%");
  grad.setAttribute("y1", "0%");
  grad.setAttribute("x2", "100%");
  grad.setAttribute("y2", "100%");

  const stop1 = document.createElementNS(svgNS, "stop");
  stop1.setAttribute("offset", "0%");
  stop1.setAttribute("stop-color", "#8B5CF6");

  const stop2 = document.createElementNS(svgNS, "stop");
  stop2.setAttribute("offset", "100%");
  stop2.setAttribute("stop-color", "#22D3EE");

  grad.append(stop1, stop2);
  defs.appendChild(grad);

  const track = document.createElementNS(svgNS, "circle");
  track.setAttribute("class", "score-ring-track");
  track.setAttribute("cx", "30");
  track.setAttribute("cy", "30");
  track.setAttribute("r", String(radius));

  const progress = document.createElementNS(svgNS, "circle");
  progress.setAttribute("class", "score-ring-progress");
  progress.setAttribute("cx", "30");
  progress.setAttribute("cy", "30");
  progress.setAttribute("r", String(radius));
  progress.setAttribute("stroke", `url(#${gradId})`);
  progress.setAttribute("stroke-dasharray", String(circumference));
  progress.setAttribute("stroke-dashoffset", String(circumference));

  svg.append(defs, track, progress);

  const ring = el(
    "div",
    { className: size === "sm" ? "score-ring score-ring-sm" : "score-ring" },
    svg,
    el("span", { className: "score-ring-value", text: `${clamped}` })
  );

  // Trigger smooth stroke transition on next animation frame
  requestAnimationFrame(() => {
    progress.style.strokeDashoffset = String(offset);
  });

  return ring;
}

/**
 * Builds an item card for the home feed.
 */
export function createItemCard(item) {
  const href = withMockParam(`item.html?id=${encodeURIComponent(item.id)}`);
  const cat = normalizeCategory(item.category);

  const topBadges = el(
    "div",
    { className: "media-top-badges" },
    createTypeBadge(item.type),
    item.status === "MATCHED"
      ? el("span", { className: "badge badge-matched", text: t("status.MATCHED") })
      : createStatusBadge(item.status)
  );

  const media = el(
    "div",
    { className: "item-media" },
    createCategoryVisual(cat, item.title || `${cat} photo`, item.imageUrl || ""),
    topBadges,
    el(
      "div",
      { className: "media-bottom-title" },
      el("h3", { text: item.title || t("common.untitled") })
    )
  );

  const body = el(
    "div",
    { className: "item-body" },
    el(
      "div",
      { className: "item-meta" },
      el("span", { className: "category-tag", text: t(`cat.${cat}`) }),
      el("span", { className: "mono", text: `ID #${item.id}` })
    ),
    el(
      "div",
      { className: "item-meta-row" },
      el("span", { text: `📍 ${item.location || t("common.campus")}` }),
      el("span", { className: "mono", text: item.date || "" })
    )
  );

  return el("a", { className: "item-card", href }, media, body);
}

/**
 * Displays a dismissible status toast in the bottom-right corner.
 */
export function showToast(message, variant = "info") {
  let region = document.getElementById("toast-region");
  if (!region) {
    region = el("div", {
      id: "toast-region",
      className: "toast-region",
      role: "status",
      "aria-live": "polite",
    });
    document.body.appendChild(region);
  }

  const toast = el("div", {
    className: `toast ${variant === "success" ? "is-success" : variant === "error" ? "is-error" : ""}`,
    text: message,
  });
  region.appendChild(toast);

  setTimeout(() => {
    toast.remove();
  }, 3800);
}

/**
 * Renders an error banner inside a target element, with an optional Retry button.
 */
export function renderErrorBanner(container, message, onRetry) {
  container.textContent = "";
  const actions = el(
    "div",
    { style: "display:flex;gap:8px;flex-wrap:wrap;" },
    onRetry
      ? el("button", { type: "button", className: "btn btn-glass btn-sm", text: t("common.retry"), onClick: onRetry })
      : null,
    !isMockMode() && onRetry
      ? el("button", {
          type: "button",
          className: "btn btn-primary btn-sm",
          text: t("common.openMock"),
          onClick: () => {
            const url = new URL(window.location.href);
            url.searchParams.set("mock", "1");
            window.location.href = url.toString();
          },
        })
      : null
  );

  const banner = el(
    "div",
    { className: "banner banner-error", role: "alert" },
    el("span", { text: message }),
    actions
  );
  container.appendChild(banner);
}
