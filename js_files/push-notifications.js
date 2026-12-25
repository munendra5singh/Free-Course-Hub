import { db, auth } from "./firebase-config.js";
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  limit,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import {
  getMessaging,
  getToken,
  onMessage,
  isSupported
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-messaging.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

const STORAGE_KEYS = {
  SUBSCRIBER_ID: "fch_push_subscriber_id",
  TOKEN: "fch_fcm_token",
  TOKEN_ID: "fch_fcm_token_id",
  DISMISSED: "fch_push_prompt_dismissed",
  FOLLOWED: "fch_is_following",
  READ_IDS: "fch_notif_read_ids",
  DELETED_IDS: "fch_notif_deleted_ids"
};

let messagingInstance = null;
let swRegistration = null;
let notificationsCache = [];
let previousAuthUid = null;

function getRootPrefix() {
  const path = String(window.location.pathname || "").toLowerCase();
  if (path.includes("/sections/") || path.includes("/roadmap/")) {
    return "../";
  }
  return "./";
}

function getPushConfig() {
  const base = window.FCH_PUSH_CONFIG || {};
  const remoteSettings =
    typeof window.FreeCourseYouTube !== "undefined" &&
    typeof window.FreeCourseYouTube.getSiteSettings === "function"
      ? window.FreeCourseYouTube.getSiteSettings()
      : {};
  return {
    vapidKey: remoteSettings.fcmVapidKey || base.vapidKey || "",
    workerUrl: remoteSettings.pushWorkerUrl || base.workerUrl || ""
  };
}

function isVapidConfigured(key) {
  return Boolean(key && !key.includes("REPLACE_WITH_YOUR"));
}

function getLanguage() {
  try {
    const saved = localStorage.getItem("fch_lang");
    if (saved === "hi" || saved === "Hindi") return "hi";
    if (typeof window.FreeCourseYouTube !== "undefined" && typeof window.FreeCourseYouTube.getSiteSettings === "function") {
      const s = window.FreeCourseYouTube.getSiteSettings();
      if (s && s.defaultLanguage === "Hindi" && document.documentElement.lang === "hi") return "hi";
    }
  } catch (e) {}
  return "en";
}

function getCopy() {
  const lang = getLanguage();
  if (lang === "hi") {
    return {
      heading: "Stay Updated! / अपडेट रहें!",
      desc: "नया कोर्स पब्लिश होते ही तुरंत नोटिफिकेशन पाएं। सीखने का कोई भी अवसर न चूकें।",
      enable: "Enable Notifications",
      later: "Maybe Later",
      notifTitle: "Notifications",
      markAll: "Mark all read",
      empty: "No notifications yet.",
      viewCourse: "View Course",
      viewAll: "All Notifications",
      enableToggle: "Push Alerts: ON",
      disabledToggle: "Enable Push Alerts",
      iosHint: "iPhone/iPad (iOS 16.4+): Add this site to your Home Screen via Share → Add to Home Screen to receive push notifications."
    };
  }
  return {
    heading: "Stay Updated!",
    desc: "Get notified whenever a new course is published. Never miss an opportunity to learn something new.",
    enable: "Enable Notifications",
    later: "Maybe Later",
    notifTitle: "Notifications",
    markAll: "Mark all read",
    empty: "No notifications yet.",
    viewCourse: "View Course",
    viewAll: "All Notifications",
    enableToggle: "Push Alerts: ON",
    disabledToggle: "Enable Push Alerts",
    iosHint: "iOS Safari (16.4+): Tap Share → Add to Home Screen and open from your Home Screen to enable push notifications."
  };
}

function getOrCreateSubscriberId(followerPhone) {
  if (auth.currentUser && auth.currentUser.uid) {
    return auth.currentUser.uid;
  }
  if (followerPhone) {
    const id = "follower_" + String(followerPhone).replace(/[^a-zA-Z0-9_-]/g, "");
    try { localStorage.setItem(STORAGE_KEYS.SUBSCRIBER_ID, id); } catch (e) {}
    return id;
  }
  try {
    let existing = localStorage.getItem(STORAGE_KEYS.SUBSCRIBER_ID);
    if (!existing) {
      existing = "guest_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
      localStorage.setItem(STORAGE_KEYS.SUBSCRIBER_ID, existing);
    }
    return existing;
  } catch (e) {
    return "guest_" + Date.now();
  }
}

async function hashTokenId(token) {
  try {
    const data = new TextEncoder().encode(token);
    const hashBuf = await crypto.subtle.digest("SHA-256", data);
    const arr = Array.from(new Uint8Array(hashBuf));
    return arr.slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch (e) {
    return "tok_" + token.slice(-24).replace(/[^a-zA-Z0-9_-]/g, "");
  }
}

async function ensureServiceWorker() {
  if (swRegistration) return swRegistration;
  if (!("serviceWorker" in navigator)) return null;
  const swUrl = getRootPrefix() + "firebase-messaging-sw.js";
  try {
    swRegistration = await navigator.serviceWorker.register(swUrl, {
      scope: getRootPrefix()
    });
    return swRegistration;
  } catch (err) {
    console.warn("Service worker registration skipped:", err && err.message ? err.message : err);
    return null;
  }
}

const shownForegroundIds = new Set();

async function showSystemNotificationInForeground({ title, body, thumbnail, targetUrl, eventId }) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const tag = eventId ? `fch-course-${eventId}` : `fch-fg-${Date.now()}`;
  const icon = getRootPrefix() + "favicon.png";
  const resolvedUrl = resolveCourseTargetUrl(targetUrl);
  try {
    const reg = swRegistration || (await ensureServiceWorker());
    if (reg && typeof reg.showNotification === "function") {
      await reg.showNotification(title, {
        body,
        icon,
        badge: icon,
        image: thumbnail || undefined,
        tag,
        renotify: false,
        data: { url: resolvedUrl, eventId: eventId || "" }
      });
      return;
    }
  } catch (e) {}
  try {
    const n = new Notification(title, { body, icon, tag });
    n.onclick = () => {
      try { window.focus(); } catch (err) {}
      if (resolvedUrl) window.location.href = resolvedUrl;
      n.close();
    };
  } catch (e) {}
}

async function initMessaging() {
  if (messagingInstance) return messagingInstance;
  try {
    const supported = await isSupported();
    if (!supported) return null;
    messagingInstance = getMessaging(db.app);
    onMessage(messagingInstance, (payload) => {
      const data = (payload && payload.data) || {};
      const notif = (payload && payload.notification) || {};
      const eventId = data.eventId || data.courseId || "";
      if (eventId && shownForegroundIds.has(eventId)) return;
      if (eventId) {
        shownForegroundIds.add(eventId);
        if (shownForegroundIds.size > 50) {
          shownForegroundIds.delete(shownForegroundIds.values().next().value);
        }
      }
      const title = data.title || notif.title || "New Course Available! 🎓";
      const body = data.body || notif.body || "A new course has been published on FreeCourseHub.";
      const targetUrl = data.targetUrl || (getRootPrefix() + "sections/Courses.html");
      const thumbnail = data.thumbnail || notif.image || "";

      showForegroundBanner({ title, body, targetUrl });
      showSystemNotificationInForeground({ title, body, thumbnail, targetUrl, eventId });
    });
    return messagingInstance;
  } catch (err) {
    console.warn("FCM initialization unavailable:", err && err.message ? err.message : err);
    return null;
  }
}

function showForegroundBanner({ title, body, targetUrl }) {
  let toast = document.getElementById("fchFgPushToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "fchFgPushToast";
    toast.className = "fch-fg-push-toast";
    document.body.appendChild(toast);
  }
  toast.innerHTML = `
    <div class="fch-fg-push-icon"><i class="fas fa-bell"></i></div>
    <div class="fch-fg-push-body">
      <strong></strong>
      <p></p>
    </div>
    <a class="fch-fg-push-link" href="${targetUrl}">Open</a>
    <button type="button" class="fch-fg-push-close" aria-label="Close"><i class="fas fa-times"></i></button>
  `;
  toast.querySelector("strong").textContent = title;
  toast.querySelector("p").textContent = body;
  toast.querySelector(".fch-fg-push-close").addEventListener("click", () => {
    toast.classList.remove("visible");
  });
  toast.classList.add("visible");
  setTimeout(() => toast.classList.remove("visible"), 7000);
}

async function saveTokenToFirestore(token, meta = {}) {
  const userId = getOrCreateSubscriberId(meta.followerPhone);
  const tokenId = await hashTokenId(token);

  if (auth.currentUser && auth.currentUser.uid === userId) {
    const payload = {
      token: token,
      tokenId: tokenId,
      userId: userId,
      active: true,
      unfollowed: false,
      platform: navigator.platform || "web",
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp()
    };
    await setDoc(doc(db, "users", userId, "pushTokens", tokenId), payload, { merge: true });
  } else {
    const cfg = getPushConfig();
    const workerBase = String(cfg.workerUrl || "").trim().replace(/\/+$/, "");
    if (!workerBase || workerBase.includes("YOUR_SUBDOMAIN")) {
      throw new Error("Push registration backend is not configured yet.");
    }
    const res = await fetch(`${workerBase}/api/push/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        token,
        tokenId,
        subscriberProof: localStorage.getItem("fch_push_sub_proof") || "",
        followerKey: localStorage.getItem("fch_follower_key") || "",
        followerProof: localStorage.getItem("fch_follower_proof") || "",
        platform: navigator.platform || "web"
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || "Push token registration failed.");
    }
    if (data.subscriberProof) {
      try { localStorage.setItem("fch_push_sub_proof", data.subscriberProof); } catch (e) {}
    }
  }

  try {
    localStorage.setItem(STORAGE_KEYS.TOKEN, token);
    localStorage.setItem(STORAGE_KEYS.TOKEN_ID, tokenId);
    localStorage.setItem(STORAGE_KEYS.SUBSCRIBER_ID, userId);
  } catch (e) {}
  return { userId, tokenId };
}

export async function enablePushNotifications(meta = {}) {
  if (!("Notification" in window)) {
    return { ok: false, reason: "unsupported", message: "Push notifications are not supported in this browser." };
  }
  const cfg = getPushConfig();
  if (!isVapidConfigured(cfg.vapidKey)) {
    return {
      ok: false,
      reason: "missing-vapid",
      message: "Push notifications are not configured yet (missing VAPID Public Key in js_files/push-config.js)."
    };
  }

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }
  if (permission !== "granted") {
    return {
      ok: false,
      reason: "denied",
      message: "Notification permission was denied. You can enable it later in your browser settings."
    };
  }

  const reg = await ensureServiceWorker();
  const msg = await initMessaging();
  if (!reg || !msg) {
    return { ok: false, reason: "sw-failed", message: "Service Worker or Firebase Messaging is unavailable in this browser." };
  }

  const token = await getToken(msg, {
    vapidKey: cfg.vapidKey,
    serviceWorkerRegistration: reg
  });
  if (!token) {
    return { ok: false, reason: "no-token", message: "Unable to generate FCM registration token." };
  }

  await saveTokenToFirestore(token, meta);
  renderNotificationCenter();
  if (window.FCHAnalytics) {
    window.FCHAnalytics.track("notification_permission_granted", { method: "fcm_web_push" }, "perm_granted");
  }
  return { ok: true, token };
}

export async function disablePushNotifications() {
  try {
    const userId = localStorage.getItem(STORAGE_KEYS.SUBSCRIBER_ID);
    const tokenId = localStorage.getItem(STORAGE_KEYS.TOKEN_ID);
    if (userId && tokenId) {
      if (auth.currentUser && auth.currentUser.uid === userId) {
        await setDoc(
          doc(db, "users", userId, "pushTokens", tokenId),
          { active: false, unfollowed: true, updatedAt: serverTimestamp() },
          { merge: true }
        );
      } else {
        const cfg = getPushConfig();
        const workerBase = String(cfg.workerUrl || "").trim().replace(/\/+$/, "");
        const subscriberProof = localStorage.getItem("fch_push_sub_proof") || "";
        if (workerBase && !workerBase.includes("YOUR_SUBDOMAIN") && subscriberProof) {
          await fetch(`${workerBase}/api/push/unregister`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId, tokenId, subscriberProof })
          }).catch(() => {});
        }
      }
    }
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
  } catch (err) {
    console.warn("Disable push error:", err);
  }
  renderNotificationCenter();
}

export async function handleUnfollow() {
  try {
    localStorage.setItem(STORAGE_KEYS.FOLLOWED, "false");
  } catch (e) {}
  if (typeof window.unfollowCommunityUser === "function") {
    await window.unfollowCommunityUser();
  }
  await disablePushNotifications();
  if (window.FCHAnalytics) {
    window.FCHAnalytics.track("course_unfollow", { method: "push_opt_out" }, "unfollow");
  }
}

// --- STAY UPDATED! PERMISSION MODAL ---
function ensurePermissionModal() {
  if (document.getElementById("fchPushOptInModal")) return;
  const copy = getCopy();
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
  const modal = document.createElement("div");
  modal.id = "fchPushOptInModal";
  modal.className = "fch-push-modal-overlay";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "fchPushModalHeading");
  modal.innerHTML = `
    <div class="fch-push-modal-card">
      <div class="fch-push-modal-icon"><i class="fas fa-bell"></i></div>
      <h3 id="fchPushModalHeading">${copy.heading}</h3>
      <p>${copy.desc}</p>
      ${isIOS ? `<p class="fch-ios-hint"><i class="fas fa-info-circle"></i> ${copy.iosHint}</p>` : ""}
      <p class="fch-push-modal-status" id="fchPushModalStatus" style="display:none;"></p>
      <div class="fch-push-modal-actions">
        <button type="button" class="fch-push-btn-sec" id="fchPushLaterBtn">${copy.later}</button>
        <button type="button" class="fch-push-btn-pri" id="fchPushEnableBtn"><i class="fas fa-bell"></i> ${copy.enable}</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  modal.querySelector("#fchPushLaterBtn").addEventListener("click", () => {
    try { localStorage.setItem(STORAGE_KEYS.DISMISSED, String(Date.now())); } catch (e) {}
    modal.classList.remove("active");
  });

  modal.querySelector("#fchPushEnableBtn").addEventListener("click", async () => {
    const btn = modal.querySelector("#fchPushEnableBtn");
    const statusEl = modal.querySelector("#fchPushModalStatus");
    btn.disabled = true;
    btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Enabling...';
    try {
      const meta = JSON.parse(modal.dataset.followMeta || "{}");
      const res = await enablePushNotifications(meta);
      if (res.ok) {
        modal.classList.remove("active");
      } else if (statusEl) {
        statusEl.textContent = res.message;
        statusEl.style.display = "block";
      }
    } catch (err) {
      if (statusEl) {
        statusEl.textContent = (err && err.message) ? err.message : "Unable to enable notifications.";
        statusEl.style.display = "block";
      }
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-bell"></i> ' + copy.enable;
    }
  });
}

export function promptNotificationOptInAfterFollow(meta = {}) {
  try {
    localStorage.setItem(STORAGE_KEYS.FOLLOWED, "true");
  } catch (e) {}

  if (!("Notification" in window)) return;
  if (Notification.permission === "denied") return;
  if (Notification.permission === "granted") {
    // Already granted — silently register/refresh token for this follower
    enablePushNotifications(meta).catch(() => {});
    return;
  }

  ensurePermissionModal();
  const modal = document.getElementById("fchPushOptInModal");
  if (modal) {
    modal.dataset.followMeta = JSON.stringify(meta || {});
    modal.classList.add("active");
  }
}

// --- NOTIFICATION CENTER (BELL + DROPDOWN + PAGE HELPERS) ---
function getIdList(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key));
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function saveIdList(key, arr) {
  try { localStorage.setItem(key, JSON.stringify(arr)); } catch (e) {}
}

export function markNotificationRead(id) {
  const list = getIdList(STORAGE_KEYS.READ_IDS);
  if (!list.includes(id)) {
    list.push(id);
    saveIdList(STORAGE_KEYS.READ_IDS, list);
  }
  renderNotificationCenter();
}

export function markAllNotificationsRead() {
  const ids = notificationsCache.map((n) => n.id);
  saveIdList(STORAGE_KEYS.READ_IDS, Array.from(new Set(getIdList(STORAGE_KEYS.READ_IDS).concat(ids))));
  renderNotificationCenter();
}

export function deleteLocalNotification(id) {
  const list = getIdList(STORAGE_KEYS.DELETED_IDS);
  if (!list.includes(id)) {
    list.push(id);
    saveIdList(STORAGE_KEYS.DELETED_IDS, list);
  }
  renderNotificationCenter();
}

export function getVisibleNotifications() {
  const readIds = new Set(getIdList(STORAGE_KEYS.READ_IDS));
  const deletedIds = new Set(getIdList(STORAGE_KEYS.DELETED_IDS));
  return notificationsCache
    .filter((n) => !deletedIds.has(n.id))
    .map((n) => Object.assign({}, n, { isRead: readIds.has(n.id) }));
}

function resolveCourseTargetUrl(rawUrl) {
  if (!rawUrl) return getRootPrefix() + "sections/Courses.html";
  if (/^https?:\/\//i.test(rawUrl)) return rawUrl;
  return getRootPrefix() + rawUrl.replace(/^\.?\//, "");
}

function injectHeaderBell() {
  const path = String(window.location.pathname || "").toLowerCase();
  if (path.includes("admin-dashboard") || path.includes("admin-login")) return;
  const navGroup = document.querySelector(".navbar .nav-right-group");
  if (!navGroup || document.getElementById("fchNotifWrap")) return;

  const copy = getCopy();
  const wrap = document.createElement("div");
  wrap.id = "fchNotifWrap";
  wrap.className = "fch-notif-wrap";
  wrap.innerHTML = `
    <button type="button" id="fchNotifBellBtn" class="fch-notif-bell" aria-label="${copy.notifTitle}" aria-expanded="false" aria-haspopup="true">
      <i class="fas fa-bell"></i>
      <span class="fch-notif-badge" id="fchNotifBadge" style="display:none;">0</span>
    </button>
    <div class="fch-notif-dropdown" id="fchNotifDropdown" hidden>
      <div class="fch-notif-dd-head">
        <strong>${copy.notifTitle}</strong>
        <button type="button" class="fch-notif-link-btn" id="fchMarkAllReadBtn">${copy.markAll}</button>
      </div>
      <div class="fch-notif-dd-list" id="fchNotifDropdownList"></div>
      <div class="fch-notif-dd-foot">
        <button type="button" class="fch-notif-link-btn" id="fchNotifPushToggleBtn"></button>
        <a href="${getRootPrefix()}sections/notifications.html" class="fch-notif-all-link">${copy.viewAll} →</a>
      </div>
    </div>
  `;

  navGroup.insertBefore(wrap, navGroup.firstChild);

  const bellBtn = wrap.querySelector("#fchNotifBellBtn");
  const dropdown = wrap.querySelector("#fchNotifDropdown");

  bellBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = !dropdown.hidden;
    dropdown.hidden = isOpen;
    bellBtn.setAttribute("aria-expanded", String(!isOpen));
  });

  document.addEventListener("click", (e) => {
    if (!wrap.contains(e.target)) {
      dropdown.hidden = true;
      bellBtn.setAttribute("aria-expanded", "false");
    }
  });

  wrap.querySelector("#fchMarkAllReadBtn").addEventListener("click", () => markAllNotificationsRead());

  wrap.querySelector("#fchNotifPushToggleBtn").addEventListener("click", async () => {
    const isGrantedAndHasToken =
      "Notification" in window &&
      Notification.permission === "granted" &&
      Boolean(localStorage.getItem(STORAGE_KEYS.TOKEN));
    if (isGrantedAndHasToken) {
      await disablePushNotifications();
    } else {
      const res = await enablePushNotifications();
      if (!res.ok) alert(res.message);
    }
  });
}

function renderNotificationCenter() {
  const list = getVisibleNotifications();
  const unreadCount = list.filter((n) => !n.isRead).length;
  const copy = getCopy();

  const badge = document.getElementById("fchNotifBadge");
  if (badge) {
    badge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    badge.style.display = unreadCount > 0 ? "inline-flex" : "none";
  }

  const pushToggleBtn = document.getElementById("fchNotifPushToggleBtn");
  if (pushToggleBtn) {
    const active = "Notification" in window && Notification.permission === "granted" && Boolean(localStorage.getItem(STORAGE_KEYS.TOKEN));
    pushToggleBtn.textContent = active ? copy.enableToggle : copy.disabledToggle;
  }

  const ddList = document.getElementById("fchNotifDropdownList");
  if (ddList) {
    if (list.length === 0) {
      ddList.innerHTML = `<div class="fch-notif-empty">${copy.empty}</div>`;
    } else {
      ddList.innerHTML = list.slice(0, 6).map((n) => {
        const href = resolveCourseTargetUrl(n.targetUrl);
        const dateStr = n.createdAtIso ? new Date(n.createdAtIso).toLocaleDateString() : "";
        return `
          <div class="fch-notif-item ${n.isRead ? "is-read" : "is-unread"}" data-notif-id="${n.id}">
            <img src="${n.thumbnail || getRootPrefix() + "preview.png"}" alt="" class="fch-notif-thumb" />
            <div class="fch-notif-content">
              <strong></strong>
              <p></p>
              <div class="fch-notif-meta">
                <span>${dateStr}</span>
                <a href="${href}" class="fch-notif-view">${copy.viewCourse}</a>
                <button type="button" class="fch-notif-del" data-del-notif="${n.id}" aria-label="Delete notification"><i class="fas fa-trash"></i></button>
              </div>
            </div>
          </div>
        `;
      }).join("");

      ddList.querySelectorAll(".fch-notif-item").forEach((el, idx) => {
        const item = list[idx];
        el.querySelector("strong").textContent = item.title || "New Course Available";
        el.querySelector("p").textContent = item.body || "";
        el.querySelector(".fch-notif-view").addEventListener("click", () => {
          markNotificationRead(item.id);
          if (window.FCHAnalytics) {
            window.FCHAnalytics.track("notification_clicked", {
              notification_id: String(item.id),
              course_id: String(item.courseId || "")
            }, String(item.id));
          }
        });
        el.querySelector("[data-del-notif]").addEventListener("click", (e) => {
          e.stopPropagation();
          deleteLocalNotification(item.id);
        });
      });
    }
  }

  // Dispatch event for sections/notifications.html page
  window.dispatchEvent(new CustomEvent("fch:notifications-updated", { detail: { notifications: list } }));
}

// Subscribe to Firestore notifications collection
onSnapshot(
  query(collection(db, "notifications"), orderBy("createdAt", "desc"), limit(30)),
  (snapshot) => {
    const items = [];
    snapshot.forEach((docSnap) => {
      items.push(Object.assign({ id: docSnap.id }, docSnap.data()));
    });
    notificationsCache = items;
    renderNotificationCenter();
  },
  (err) => {
    console.warn("Notifications listener warning:", err && err.code ? err.code : err);
  }
);

// Sync token on Auth state change (logout cleanup & multi-device refresh)
onAuthStateChanged(auth, async (user) => {
  if (previousAuthUid && !user) {
    // User logged out: deactivate token under previous user account
    try {
      const tokenId = localStorage.getItem(STORAGE_KEYS.TOKEN_ID);
      if (tokenId) {
        await setDoc(
          doc(db, "users", previousAuthUid, "pushTokens", tokenId),
          { active: false, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
    } catch (e) {}
  }
  previousAuthUid = user ? user.uid : null;

  // Refresh token if permission is already granted & user hasn't opted out
  if ("Notification" in window && Notification.permission === "granted" && localStorage.getItem(STORAGE_KEYS.TOKEN)) {
    enablePushNotifications().catch(() => {});
  }
});

// Expose global API for community.js & notifications.html
window.FCHPush = {
  enablePushNotifications,
  disablePushNotifications,
  handleUnfollow,
  promptNotificationOptInAfterFollow,
  markNotificationRead,
  markAllNotificationsRead,
  deleteLocalNotification,
  getVisibleNotifications,
  resolveCourseTargetUrl
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    injectHeaderBell();
    renderNotificationCenter();
  });
} else {
  injectHeaderBell();
  renderNotificationCenter();
}
