import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { buildAnnouncementMarkup } from "./announcement-template.js";

let allPublicAnnouncements = [];
let tickerStarted = false;

function toMs(val, iso) {
  if (val && typeof val.toMillis === "function") return val.toMillis();
  if (val && typeof val.seconds === "number") return val.seconds * 1000;
  if (iso) {
    const p = Date.parse(iso);
    if (!Number.isNaN(p)) return p;
  }
  return 0;
}

function isAnnouncementCurrentlyActive(ann) {
  if (!ann) return false;
  const st = ann.status;
  if (st !== "published" && st !== "scheduled") return false;
  const now = Date.now();
  const startMs = toMs(ann.startAt, ann.startAtIso);
  const expMs = toMs(ann.expiresAt, ann.expiresAtIso);
  if (st === "scheduled" && (!startMs || startMs > now)) return false;
  if (startMs > 0 && startMs > now) return false;
  if (expMs > 0 && expMs <= now) return false;
  return true;
}

function dismissKey(ann) {
  return `fch_ann_dismissed_${ann.id}_${ann.updatedAtIso || "1"}`;
}

function isDismissed(ann) {
  try {
    return sessionStorage.getItem(dismissKey(ann)) === "1";
  } catch (e) {
    return false;
  }
}

function markDismissed(ann) {
  try {
    sessionStorage.setItem(dismissKey(ann), "1");
  } catch (e) {}
}

function renderBars(bars) {
  let wrap = document.getElementById("fchAnnBarWrap");
  const visibleBars = bars.filter((a) => !isDismissed(a));
  if (!visibleBars.length) {
    if (wrap) wrap.remove();
    return;
  }
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "fchAnnBarWrap";
    wrap.className = "fch-ann-bar-wrap";
    document.body.prepend(wrap);
  }
  wrap.innerHTML = visibleBars.map((a) => buildAnnouncementMarkup(a)).join("");

  wrap.querySelectorAll(".fch-ann-close-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const bar = btn.closest(".fch-ann-bar");
      const id = bar && bar.getAttribute("data-ann-id");
      const ann = visibleBars.find((x) => x.id === id);
      if (ann) markDismissed(ann);
      if (bar) bar.remove();
      if (!wrap.children.length) wrap.remove();
    });
  });
}

function renderBanners(banners) {
  let wrap = document.getElementById("fchAnnBannerWrap");
  const visibleBanners = banners.filter((a) => !isDismissed(a));
  if (!visibleBanners.length) {
    if (wrap) wrap.remove();
    return;
  }
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "fchAnnBannerWrap";
    wrap.className = "fch-ann-banner-wrap";
    const anchor =
      document.querySelector(".hero-container, .hero, .courses-hero, #heroSection, main > section:first-child") ||
      document.querySelector("main") ||
      document.querySelector("header, nav");
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
    } else {
      document.body.appendChild(wrap);
    }
  }
  wrap.innerHTML = visibleBanners.map((a) => buildAnnouncementMarkup(a)).join("");

  wrap.querySelectorAll(".fch-ann-close-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const card = btn.closest(".fch-ann-banner");
      const id = card && card.getAttribute("data-ann-id");
      const ann = visibleBanners.find((x) => x.id === id);
      if (ann) markDismissed(ann);
      if (card) card.remove();
      if (!wrap.children.length) wrap.remove();
    });
  });
}

function renderPopup(popups) {
  const existing = document.getElementById("fchAnnPopupOverlay");
  const nextPopup = popups.find((a) => !isDismissed(a));
  if (!nextPopup) {
    if (existing) existing.remove();
    return;
  }
  if (existing && existing.getAttribute("data-ann-id") === nextPopup.id) {
    return;
  }
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.id = "fchAnnPopupOverlay";
  overlay.className = "fch-ann-popup-overlay";
  overlay.setAttribute("data-ann-id", nextPopup.id);
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.innerHTML = buildAnnouncementMarkup(nextPopup);

  const closePopup = () => {
    markDismissed(nextPopup);
    overlay.remove();
    renderPopup(popups);
  };

  overlay.querySelector(".fch-ann-popup-close").addEventListener("click", closePopup);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closePopup();
  });

  document.body.appendChild(overlay);
}

function renderActiveAnnouncements() {
  const active = allPublicAnnouncements.filter(isAnnouncementCurrentlyActive);
  renderBars(active.filter((a) => a.displayStyle === "bar"));
  renderBanners(active.filter((a) => a.displayStyle === "banner"));
  renderPopup(active.filter((a) => a.displayStyle === "popup"));
}

function initAnnouncementsListener() {
  const q = query(collection(db, "announcements"), where("status", "in", ["published", "scheduled"]));
  onSnapshot(
    q,
    (snapshot) => {
      const list = [];
      snapshot.forEach((docSnap) => {
        list.push(Object.assign({ id: docSnap.id }, docSnap.data()));
      });
      allPublicAnnouncements = list;
      renderActiveAnnouncements();
    },
    (err) => {
      console.warn("Announcements listener skipped:", err && err.code ? err.code : err);
    }
  );

  if (!tickerStarted) {
    tickerStarted = true;
    setInterval(renderActiveAnnouncements, 15000);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAnnouncementsListener);
} else {
  initAnnouncementsListener();
}
