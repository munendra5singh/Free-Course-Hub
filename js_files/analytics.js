/* FreeCourseHub — Centralized Google Analytics 4 (GA4) Integration */
(function (global) {
  "use strict";

  // Centralized GA4 Measurement ID (matches firebase-config.js)
  const GA_MEASUREMENT_ID = "G-3VVD9MY4W1";

  function isPrivateAdminPage() {
    const path = String(window.location.pathname || "").toLowerCase();
    return path.includes("admin-login") || path.includes("admin-dashboard");
  }

  function sanitizeSearchText(raw) {
    if (!raw || typeof raw !== "string") return "";
    return raw
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
      .replace(/\b\d{7,15}\b/g, "[number]")
      .trim()
      .slice(0, 80);
  }

  function initGA4() {
    if (isPrivateAdminPage()) return;
    if (global.__fchGaInitialized) return;
    global.__fchGaInitialized = true;

    global.dataLayer = global.dataLayer || [];
    if (typeof global.gtag !== "function") {
      global.gtag = function () {
        global.dataLayer.push(arguments);
      };
    }

    // Prevent loading Google Tag script more than once per page
    const existingScript = document.querySelector('script[src*="googletagmanager.com/gtag/js"]');
    if (!existingScript) {
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(GA_MEASUREMENT_ID);
      document.head.appendChild(script);
    }

    global.gtag("js", new Date());
    global.gtag("config", GA_MEASUREMENT_ID, {
      send_page_view: true
    });
  }

  const recentEventKeys = new Map();
  function isDuplicateEvent(eventName, dedupeKey) {
    if (!dedupeKey) return false;
    const key = eventName + "::" + dedupeKey;
    const now = Date.now();
    const prev = recentEventKeys.get(key) || 0;
    if (now - prev < 1500) {
      return true;
    }
    recentEventKeys.set(key, now);
    if (recentEventKeys.size > 100) {
      const firstKey = recentEventKeys.keys().next().value;
      recentEventKeys.delete(firstKey);
    }
    return false;
  }

  const OFFLINE_QUEUE_KEY = "fch_ga_offline_queue";

  function queueOfflineEvent(eventName, safeParams) {
    if (eventName === "page_view") return;
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      const list = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(list)) return;
      list.push({ eventName: eventName, params: safeParams });
      if (list.length > 25) list.splice(0, list.length - 25);
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function flushOfflineQueue() {
    if (!navigator.onLine || typeof global.gtag !== "function") return;
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      if (!raw) return;
      const list = JSON.parse(raw);
      localStorage.removeItem(OFFLINE_QUEUE_KEY);
      if (!Array.isArray(list) || list.length === 0) return;
      list.forEach((item) => {
        if (item && item.eventName) {
          global.gtag("event", item.eventName, item.params || {});
        }
      });
    } catch (e) {}
  }

  function track(eventName, params = {}, dedupeKey = "") {
    if (isPrivateAdminPage()) return;
    if (!eventName || typeof global.gtag !== "function") return;
    if (isDuplicateEvent(eventName, dedupeKey)) return;

    // Strip any accidental sensitive keys
    const safeParams = {};
    const blockedKeys = new Set(["email", "phone", "password", "token", "fcm_token", "secret"]);
    Object.keys(params || {}).forEach((k) => {
      if (!blockedKeys.has(k.toLowerCase()) && params[k] !== undefined && params[k] !== null) {
        safeParams[k] = params[k];
      }
    });

    if (!navigator.onLine) {
      queueOfflineEvent(eventName, safeParams);
      return;
    }

    global.gtag("event", eventName, safeParams);
  }

  global.addEventListener("online", flushOfflineQueue);
  if (navigator.onLine) {
    setTimeout(flushOfflineQueue, 1500);
  }

  let searchTimer = null;
  function trackSearchDebounced(queryText, resultCount, selectedCategory) {
    clearTimeout(searchTimer);
    const cleaned = sanitizeSearchText(queryText);
    if (!cleaned || cleaned.length < 2) return;
    searchTimer = setTimeout(() => {
      track(
        "course_search",
        {
          search_term: cleaned,
          result_count: Number(resultCount || 0),
          selected_category: String(selectedCategory || "All")
        },
        cleaned + "|" + resultCount
      );
    }, 650);
  }

  global.FCHAnalytics = {
    GA_MEASUREMENT_ID,
    track,
    trackSearchDebounced,
    sanitizeSearchText
  };

  initGA4();
})(window);
