/* FreeCourseHub Progressive Web App (PWA) Manager */
(function () {
  "use strict";

  const path = String(window.location.pathname || "").toLowerCase();
  if (path.includes("admin-login") || path.includes("admin-dashboard")) {
    return;
  }

  const STORAGE = {
    DISMISSED_AT: "fch_pwa_banner_dismissed_at",
    INSTALLED_HINT: "fch_pwa_installed"
  };
  const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

  let deferredPrompt = null;
  let bannerEl = null;
  let modalEl = null;
  let navInstallEl = null;
  let drawerInstallEl = null;
  let menuInstallVisible = false;

  function getRootPrefix() {
    if (path.includes("/sections/") || path.includes("/roadmap/")) {
      return "../";
    }
    return "./";
  }

  function isIOS() {
    const ua = navigator.userAgent || "";
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  }

  function isIOSChrome() {
    return isIOS() && /CriOS/i.test(navigator.userAgent || "");
  }

  function isStandaloneMode() {
    try {
      if (window.navigator.standalone === true) return true;
      if (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) return true;
      if (window.matchMedia && window.matchMedia("(display-mode: window-controls-overlay)").matches) return true;
      if (document.referrer && document.referrer.startsWith("android-app://")) return true;
    } catch (e) {}
    return false;
  }

  function isAppInstalled() {
    if (isStandaloneMode()) return true;
    try {
      if (localStorage.getItem(STORAGE.INSTALLED_HINT) === "1") {
        return true;
      }
    } catch (e) {}
    return false;
  }

  function isDismissedRecently() {
    try {
      const raw = localStorage.getItem(STORAGE.DISMISSED_AT);
      if (!raw) return false;
      const ts = Number(raw);
      if (!Number.isFinite(ts)) return false;
      return Date.now() - ts < DISMISS_COOLDOWN_MS;
    } catch (e) {
      return false;
    }
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    const prefix = getRootPrefix();
    const swUrl = prefix + "firebase-messaging-sw.js";
    window.addEventListener("load", function () {
      navigator.serviceWorker.register(swUrl, { scope: prefix }).catch(function (err) {
        console.warn("PWA Service Worker registration skipped:", err && err.message ? err.message : err);
      });
    });
  }

  function ensureNavInstallOptions() {
    const navLinks = document.querySelector(".navbar .nav-links");
    if (navLinks && !document.getElementById("fchPwaNavInstallItem")) {
      const li = document.createElement("li");
      li.id = "fchPwaNavInstallItem";
      li.className = "fch-pwa-nav-item";
      li.innerHTML =
        '<button type="button" class="fch-pwa-nav-btn" aria-label="Install FreeCourseHub App">' +
        '<i class="fas fa-download" aria-hidden="true"></i> <span>Install App</span>' +
        "</button>";
      li.querySelector("button").addEventListener("click", triggerInstall);
      navLinks.appendChild(li);
      navInstallEl = li;
    } else {
      navInstallEl = document.getElementById("fchPwaNavInstallItem");
    }

    const drawerLinks = document.querySelector(".mobile-menu-drawer .drawer-links");
    if (drawerLinks && !document.getElementById("fchPwaDrawerInstallItem")) {
      const li = document.createElement("li");
      li.id = "fchPwaDrawerInstallItem";
      li.className = "fch-pwa-drawer-item";
      li.innerHTML =
        '<button type="button" aria-label="Install FreeCourseHub App">' +
        '<i class="fas fa-download" aria-hidden="true"></i> Install App' +
        "</button>";
      li.querySelector("button").addEventListener("click", function () {
        ["mobileDrawer", "drawerOverlay", "mobileMenuDrawer", "mobileMenuOverlay"].forEach(function (id) {
          const el = document.getElementById(id);
          if (el) el.classList.remove("active");
        });
        document.body.style.overflow = "";
        triggerInstall();
      });
      drawerLinks.appendChild(li);
      drawerInstallEl = li;
    } else {
      drawerInstallEl = document.getElementById("fchPwaDrawerInstallItem");
    }
  }

  function setMenuInstallVisibility(visible) {
    ensureNavInstallOptions();
    menuInstallVisible = Boolean(visible) && !isAppInstalled();
    if (navInstallEl) navInstallEl.classList.toggle("visible", menuInstallVisible);
    if (drawerInstallEl) drawerInstallEl.classList.toggle("visible", menuInstallVisible);
  }

  function ensureBanner() {
    if (bannerEl) return bannerEl;
    const prefix = getRootPrefix();
    bannerEl = document.createElement("aside");
    bannerEl.id = "fchPwaBanner";
    bannerEl.className = "fch-pwa-banner";
    bannerEl.setAttribute("role", "dialog");
    bannerEl.setAttribute("aria-label", "Install FreeCourseHub App");
    bannerEl.innerHTML =
      '<img class="fch-pwa-logo" src="' + prefix + 'image/icons/icon-192x192.png?v=20261225" alt="FreeCourseHub Logo"/>' +
      '<div class="fch-pwa-info">' +
      '  <p class="fch-pwa-title">FreeCourseHub</p>' +
      '  <p class="fch-pwa-desc">Install our app for a better learning experience.</p>' +
      "</div>" +
      '<div class="fch-pwa-actions">' +
      '  <button type="button" class="fch-pwa-install-btn" id="fchPwaInstallBtn">' +
      '    <i class="fas fa-download" aria-hidden="true"></i> Install App' +
      "  </button>" +
      '  <button type="button" class="fch-pwa-close-btn" id="fchPwaCloseBtn" aria-label="Close install banner">' +
      '    <i class="fas fa-times" aria-hidden="true"></i>' +
      "  </button>" +
      "</div>";

    document.body.appendChild(bannerEl);
    bannerEl.querySelector("#fchPwaInstallBtn").addEventListener("click", triggerInstall);
    bannerEl.querySelector("#fchPwaCloseBtn").addEventListener("click", dismissBanner);
    return bannerEl;
  }

  function showBanner() {
    if (isAppInstalled() || isDismissedRecently()) return;
    const el = ensureBanner();
    requestAnimationFrame(function () {
      el.classList.add("visible");
    });
  }

  function hideBanner() {
    if (bannerEl) {
      bannerEl.classList.remove("visible");
    }
  }

  function dismissBanner() {
    try {
      localStorage.setItem(STORAGE.DISMISSED_AT, String(Date.now()));
    } catch (e) {}
    hideBanner();
    setMenuInstallVisibility(true);
  }

  function ensureInstructionsModal() {
    if (modalEl) return modalEl;
    const prefix = getRootPrefix();
    modalEl = document.createElement("div");
    modalEl.id = "fchPwaModalBackdrop";
    modalEl.className = "fch-pwa-modal-backdrop";
    modalEl.setAttribute("role", "dialog");
    modalEl.setAttribute("aria-modal", "true");
    modalEl.setAttribute("aria-labelledby", "fchPwaModalTitle");

    let stepsHtml = "";
    if (isIOSChrome()) {
      stepsHtml =
        '<li><span class="fch-pwa-step-num">1</span><span>Tap the <strong>Share</strong> icon in the top-right corner of Chrome.</span></li>' +
        '<li><span class="fch-pwa-step-num">2</span><span>Scroll down and tap <strong>Add to Home Screen</strong>.</span></li>' +
        '<li><span class="fch-pwa-step-num">3</span><span>Tap <strong>Add</strong> to install FreeCourseHub on your Home Screen.</span></li>';
    } else if (isIOS()) {
      stepsHtml =
        '<li><span class="fch-pwa-step-num">1</span><span>Tap the <strong>Share</strong> button at the bottom of Safari.</span></li>' +
        '<li><span class="fch-pwa-step-num">2</span><span>Scroll down and tap <strong>Add to Home Screen</strong>.</span></li>' +
        '<li><span class="fch-pwa-step-num">3</span><span>Tap <strong>Add</strong> to launch FreeCourseHub like a native app.</span></li>';
    } else {
      stepsHtml =
        '<li><span class="fch-pwa-step-num">1</span><span>Open your browser menu (<strong>⋮</strong> or <strong>⋯</strong>) or look for the <strong>Install</strong> icon in the address bar.</span></li>' +
        '<li><span class="fch-pwa-step-num">2</span><span>Select <strong>Install FreeCourseHub</strong> or <strong>Add to Home Screen</strong>.</span></li>';
    }

    modalEl.innerHTML =
      '<div class="fch-pwa-modal">' +
      '  <button type="button" class="fch-pwa-modal-close" aria-label="Close instructions"><i class="fas fa-times" aria-hidden="true"></i></button>' +
      '  <div class="fch-pwa-modal-header">' +
      '    <img src="' + prefix + 'image/icons/icon-192x192.png?v=20261225" alt="FreeCourseHub Logo"/>' +
      '    <h3 id="fchPwaModalTitle">Install FreeCourseHub</h3>' +
      "  </div>" +
      '  <ol class="fch-pwa-modal-steps">' + stepsHtml + "</ol>" +
      '  <button type="button" class="fch-pwa-modal-done">Got it</button>' +
      "</div>";

    document.body.appendChild(modalEl);
    function closeModal() {
      modalEl.classList.remove("visible");
    }
    modalEl.querySelector(".fch-pwa-modal-close").addEventListener("click", closeModal);
    modalEl.querySelector(".fch-pwa-modal-done").addEventListener("click", closeModal);
    modalEl.addEventListener("click", function (e) {
      if (e.target === modalEl) closeModal();
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modalEl.classList.contains("visible")) {
        closeModal();
      }
    });
    return modalEl;
  }

  function showInstructionsModal() {
    const el = ensureInstructionsModal();
    el.classList.add("visible");
  }

  async function triggerInstall() {
    if (isAppInstalled()) {
      hideBanner();
      setMenuInstallVisibility(false);
      return { outcome: "already_installed" };
    }

    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice && choice.outcome === "accepted") {
          handleAppInstalled();
          return { outcome: "accepted" };
        }
        dismissBanner();
        return { outcome: "dismissed" };
      } catch (err) {
        console.warn("Install prompt error:", err);
      }
    }

    showInstructionsModal();
    return { outcome: "instructions" };
  }

  function handleAppInstalled() {
    try {
      localStorage.setItem(STORAGE.INSTALLED_HINT, "1");
    } catch (e) {}
    deferredPrompt = null;
    hideBanner();
    setMenuInstallVisibility(false);
    if (modalEl) modalEl.classList.remove("visible");
  }

  function init() {
    registerServiceWorker();

    if (isStandaloneMode()) {
      handleAppInstalled();
      return;
    }

    ensureNavInstallOptions();

    document.addEventListener("fch:nav-rendered", function () {
      setMenuInstallVisibility(menuInstallVisible);
    });

    if (isAppInstalled()) {
      hideBanner();
      setMenuInstallVisibility(false);
      return;
    }

    if (isDismissedRecently()) {
      setMenuInstallVisibility(true);
    }

    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredPrompt = e;
      try {
        localStorage.removeItem(STORAGE.INSTALLED_HINT);
      } catch (err) {}
      if (isStandaloneMode()) {
        hideBanner();
        setMenuInstallVisibility(false);
        return;
      }
      if (isDismissedRecently()) {
        setMenuInstallVisibility(true);
      } else {
        showBanner();
      }
    });

    window.addEventListener("appinstalled", function () {
      handleAppInstalled();
    });

    if (window.matchMedia) {
      const mql = window.matchMedia("(display-mode: standalone)");
      const onDisplayChange = function (ev) {
        if (ev.matches) handleAppInstalled();
      };
      if (typeof mql.addEventListener === "function") {
        mql.addEventListener("change", onDisplayChange);
      } else if (typeof mql.addListener === "function") {
        mql.addListener(onDisplayChange);
      }
    }

    // iOS Safari & iOS Chrome do not fire beforeinstallprompt
    if (isIOS() && !isAppInstalled()) {
      if (isDismissedRecently()) {
        setMenuInstallVisibility(true);
      } else {
        setTimeout(showBanner, 1200);
      }
    }
  }

  function initNetworkMonitor() {
    let netBannerEl = null;
    let slowDismissed = false;

    function isSlowByConnectionApi() {
      const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
      if (!conn) return false;
      if (conn.effectiveType === "slow-2g" || conn.effectiveType === "2g") return true;
      if (typeof conn.rtt === "number" && conn.rtt > 2000) return true;
      if (typeof conn.downlink === "number" && conn.downlink > 0 && conn.downlink < 0.35) return true;
      return false;
    }

    function verifySlowConnectionAndNotify() {
      if (slowDismissed || !navigator.onLine) return;
      const start = Date.now();
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        showSlowNotice();
      }, 4500);

      fetch(getRootPrefix() + "manifest.webmanifest?ping=" + start, {
        cache: "no-store",
        signal: ctrl ? ctrl.signal : undefined
      })
        .then(function () {
          clearTimeout(timer);
          if (Date.now() - start >= 4500) {
            showSlowNotice();
          }
        })
        .catch(function () {
          clearTimeout(timer);
          if (navigator.onLine) showSlowNotice();
        });
    }

    function ensureNetBanner() {
      if (netBannerEl) return netBannerEl;
      netBannerEl = document.createElement("div");
      netBannerEl.id = "fchNetworkBanner";
      netBannerEl.className = "fch-net-banner";
      netBannerEl.setAttribute("role", "status");
      document.body.appendChild(netBannerEl);
      return netBannerEl;
    }

    function hideNetBanner() {
      if (netBannerEl) netBannerEl.classList.remove("visible");
    }

    function showOfflineNotice() {
      const el = ensureNetBanner();
      el.classList.add("is-offline");
      el.innerHTML =
        '<div class="fch-net-icon"><i class="fas fa-wifi" aria-hidden="true"></i></div>' +
        '<div class="fch-net-text">' +
        '  <strong>You\'re Offline</strong>' +
        '  <p>Browsing cached pages. Videos &amp; live updates require internet.</p>' +
        '</div>' +
        '<div class="fch-net-actions">' +
        '  <button type="button" class="fch-net-btn primary" data-net-retry>Retry</button>' +
        '  <button type="button" class="fch-net-btn" data-net-dismiss>Continue Browsing</button>' +
        '</div>';
      el.querySelector("[data-net-retry]").addEventListener("click", function () {
        window.location.reload();
      });
      el.querySelector("[data-net-dismiss]").addEventListener("click", hideNetBanner);
      el.classList.add("visible");
    }

    function showSlowNotice() {
      if (slowDismissed || !navigator.onLine) return;
      const el = ensureNetBanner();
      el.classList.remove("is-offline");
      el.innerHTML =
        '<div class="fch-net-icon"><i class="fas fa-tachometer-alt" aria-hidden="true"></i></div>' +
        '<div class="fch-net-text">' +
        '  <strong>Your Internet Connection Is Slow</strong>' +
        '  <p>Your connection seems unstable. Some content may take longer to load.</p>' +
        '</div>' +
        '<div class="fch-net-actions">' +
        '  <button type="button" class="fch-net-btn primary" data-net-retry>Retry</button>' +
        '  <button type="button" class="fch-net-btn" data-net-dismiss>Continue Browsing</button>' +
        '</div>';
      el.querySelector("[data-net-retry]").addEventListener("click", function () {
        window.location.reload();
      });
      el.querySelector("[data-net-dismiss]").addEventListener("click", function () {
        slowDismissed = true;
        hideNetBanner();
      });
      el.classList.add("visible");
    }

    if (!navigator.onLine) {
      showOfflineNotice();
    } else if (isSlowByConnectionApi()) {
      verifySlowConnectionAndNotify();
    }

    window.addEventListener("offline", function () {
      showOfflineNotice();
    });
    window.addEventListener("online", function () {
      slowDismissed = false;
      hideNetBanner();
    });

    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (conn && typeof conn.addEventListener === "function") {
      conn.addEventListener("change", function () {
        if (!navigator.onLine) return;
        if (isSlowByConnectionApi()) verifySlowConnectionAndNotify();
        else hideNetBanner();
      });
    }

    window.FCHNetwork = {
      isOffline: function () { return !navigator.onLine; },
      isSlowConnection: isSlowByConnectionApi,
      showSlowNotice: showSlowNotice,
      showOfflineNotice: showOfflineNotice,
      hideNotice: hideNetBanner
    };
  }

  function logStorageEstimate() {
    if (navigator.storage && typeof navigator.storage.estimate === "function") {
      navigator.storage.estimate().catch(function () {});
    }
  }

  window.FCHPWA = {
    triggerInstall: triggerInstall,
    dismissBanner: dismissBanner,
    isInstalled: isAppInstalled,
    showInstructionsModal: showInstructionsModal
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      init();
      initNetworkMonitor();
      logStorageEstimate();
    });
  } else {
    init();
    initNetworkMonitor();
    logStorageEstimate();
  }
})();
