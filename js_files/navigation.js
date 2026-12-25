/* FreeCourseHub Centralized Universal Navigation System */
(function () {
  "use strict";

  const path = String(window.location.pathname || "").toLowerCase();
  if (path.includes("admin-login") || path.includes("admin-dashboard")) {
    return;
  }

  const NAV_CACHE_KEY = "fch_cached_nav_items";

  const DEFAULT_NAV_ITEMS = [
    { id: "home", label: "Home", href: "index.html", visible: true },
    { id: "courses", label: "Courses", href: "sections/Courses.html", visible: true },
    { id: "favorites", label: "My Learning", href: "sections/favorites.html", visible: true },
    { id: "blog", label: "Blog", href: "sections/blog.html", visible: true },
    { id: "about", label: "About", href: "sections/about.html", visible: true },
    { id: "contact", label: "Contact", href: "sections/contact.html", visible: true }
  ];

  const ICON_MAP = {
    home: "fas fa-home",
    courses: "fas fa-book-open",
    favorites: "fas fa-heart",
    blog: "fas fa-newspaper",
    about: "fas fa-info-circle",
    contact: "fas fa-envelope"
  };

  function getPrefix() {
    if (path.includes("/sections/") || path.includes("/roadmap/")) {
      return "../";
    }
    return "./";
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getDefaultHref(id) {
    const found = DEFAULT_NAV_ITEMS.find((d) => d.id === id);
    return found ? found.href : "index.html";
  }

  function resolveHref(item) {
    const raw = (item && item.href) || getDefaultHref(item && item.id);
    if (/^https?:\/\//i.test(raw)) return raw;
    const clean = raw.replace(/^(\.\.\/|\.\/)+/, "");
    return getPrefix() + clean;
  }

  function isItemActive(item) {
    const id = String((item && item.id) || "").toLowerCase();
    if (id === "home") {
      return path === "/" || path.endsWith("/index.html") || path.endsWith("/free-course-hub-main/");
    }
    if (id === "courses") {
      return path.includes("/courses.html") || path.includes("/course-player.html");
    }
    if (id === "favorites") {
      return path.includes("/favorites.html");
    }
    if (id === "blog") {
      return path.includes("/blog.html");
    }
    if (id === "about") {
      return path.includes("/about.html");
    }
    if (id === "contact") {
      return path.includes("/contact.html");
    }
    return false;
  }

  function normalizeNavItems(rawItems) {
    const base = Array.isArray(rawItems) && rawItems.length > 0 ? rawItems : DEFAULT_NAV_ITEMS;
    const seen = new Set();
    const normalized = [];
    base.forEach((item) => {
      if (!item || !item.id || seen.has(item.id)) return;
      seen.add(item.id);
      normalized.push({
        id: item.id,
        label: item.label || item.id,
        href: item.href || getDefaultHref(item.id),
        visible: item.visible !== false
      });
    });
    DEFAULT_NAV_ITEMS.forEach((def) => {
      if (!seen.has(def.id)) {
        seen.add(def.id);
        normalized.push(Object.assign({}, def));
      }
    });
    return normalized;
  }

  function getNavItems() {
    if (
      typeof window.FreeCourseYouTube !== "undefined" &&
      typeof window.FreeCourseYouTube.getSiteSettings === "function"
    ) {
      const settings = window.FreeCourseYouTube.getSiteSettings();
      if (settings && Array.isArray(settings.navItems) && settings.navItems.length > 0) {
        return normalizeNavItems(settings.navItems);
      }
    }
    try {
      const cached = localStorage.getItem(NAV_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return normalizeNavItems(parsed);
        }
      }
    } catch (e) {}
    return normalizeNavItems(DEFAULT_NAV_ITEMS);
  }

  function cacheNavItems(items) {
    if (!Array.isArray(items) || items.length === 0) return;
    try {
      localStorage.setItem(NAV_CACHE_KEY, JSON.stringify(items));
    } catch (e) {}
  }

  function renderDesktopNav(items) {
    const navList = document.querySelector(".navbar .nav-links");
    if (!navList) return;

    const existingInstall = document.getElementById("fchPwaNavInstallItem");
    const visibleItems = items.filter((item) => item && item.visible !== false);

    navList.innerHTML = visibleItems
      .map((item) => {
        const href = resolveHref(item);
        const label = escapeHtml(item.label || item.id);
        const activeClass = isItemActive(item) ? ' class="active"' : "";
        return `<li><a${activeClass} href="${escapeHtml(href)}" data-nav-id="${escapeHtml(item.id)}">${label}</a></li>`;
      })
      .join("");

    if (existingInstall) {
      navList.appendChild(existingInstall);
    }
  }

  function renderMobileDrawer(items) {
    const drawerList = document.querySelector(".mobile-menu-drawer .drawer-links");
    if (!drawerList) return;

    const existingInstall = document.getElementById("fchPwaDrawerInstallItem");
    const visibleItems = items.filter((item) => item && item.visible !== false);
    const isDark = document.body.classList.contains("dark-mode");

    const navHtml = visibleItems
      .map((item) => {
        const href = resolveHref(item);
        const label = escapeHtml(item.label || item.id);
        const iconClass = ICON_MAP[item.id] || "fas fa-link";
        const activeClass = isItemActive(item) ? ' class="active"' : "";
        return `<li><a${activeClass} href="${escapeHtml(href)}" data-nav-id="${escapeHtml(item.id)}"><i class="${iconClass}" aria-hidden="true"></i> <span>${label}</span></a></li>`;
      })
      .join("");

    const themeActionHtml =
      `<li class="fch-drawer-divider" aria-hidden="true"></li>` +
      `<li><button type="button" data-system-action="theme" onclick="if(typeof toggleTheme==='function'){toggleTheme();} if(typeof closeMobileDrawer==='function'){closeMobileDrawer();} ['mobileDrawer','drawerOverlay','mobileMenuDrawer','mobileMenuOverlay'].forEach(function(id){var el=document.getElementById(id);if(el)el.classList.remove('active');}); document.body.style.overflow='';">` +
      `<i class="fas ${isDark ? "fa-sun" : "fa-moon"}" aria-hidden="true"></i> <span>Toggle Dark/Light Theme</span>` +
      `</button></li>`;

    drawerList.innerHTML = navHtml + themeActionHtml;

    if (existingInstall) {
      drawerList.appendChild(existingInstall);
    }
  }

  function syncMobileBottomNav(items) {
    const bottomNav = document.getElementById("mobileBottomNav");
    if (!bottomNav) return;

    const quickIds = ["home", "courses", "favorites"];
    quickIds.forEach((id) => {
      const cfg = items.find((i) => i && i.id === id);
      const link = Array.from(bottomNav.querySelectorAll("a.mobile-nav-item")).find((a) => {
        const href = (a.getAttribute("href") || "").toLowerCase();
        if (id === "home") return href.includes("index.html");
        return href.includes(id === "favorites" ? "favorites.html" : "courses.html");
      });
      if (link && cfg) {
        link.style.display = cfg.visible === false ? "none" : "";
        if (cfg.label) link.setAttribute("title", cfg.label);
      }
    });
  }

  function syncNavbarBrandLogo() {
    const logoEl = document.querySelector(".navbar .logo");
    if (!logoEl) return;
    const iconEl = logoEl.querySelector("i.fa-graduation-cap");
    if (iconEl && !logoEl.querySelector("img")) {
      const img = document.createElement("img");
      img.src = getPrefix() + "image/icons/icon-192x192.png?v=20261225";
      img.alt = "FreeCourseHub Logo";
      img.className = "fch-nav-logo-img";
      img.style.cssText = "width:28px;height:28px;border-radius:7px;object-fit:contain;vertical-align:middle;margin-right:6px;";
      iconEl.replaceWith(img);
    }
  }

  function render(explicitItems) {
    const items = normalizeNavItems(
      Array.isArray(explicitItems) && explicitItems.length > 0 ? explicitItems : getNavItems()
    );
    syncNavbarBrandLogo();
    renderDesktopNav(items);
    renderMobileDrawer(items);
    syncMobileBottomNav(items);
    document.dispatchEvent(new CustomEvent("fch:nav-rendered", { detail: { items: items } }));
  }

  window.FCHNavigation = {
    render: render,
    cacheNavItems: cacheNavItems,
    getNavItems: getNavItems,
    normalizeNavItems: normalizeNavItems,
    DEFAULT_NAV_ITEMS: DEFAULT_NAV_ITEMS
  };

  // Render immediately if DOM elements already exist (script placed at bottom of body)
  if (document.querySelector(".navbar .nav-links") || document.querySelector(".mobile-menu-drawer .drawer-links")) {
    render();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () {
      render();
    });
  } else {
    render();
  }
})();
