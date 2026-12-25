/* FreeCourseHub — Centralized Universal Footer Component */
(function (global) {
  "use strict";

  function getRootPrefix() {
    const path = String(window.location.pathname || "").toLowerCase();
    if (path.includes("/sections/") || path.includes("/roadmap/")) {
      return "../";
    }
    return "./";
  }

  function isPrivateAdminPage() {
    const path = String(window.location.pathname || "").toLowerCase();
    return path.includes("admin-login") || path.includes("admin-dashboard");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function buildFooterHtml(prefix) {
    const settings =
      typeof global.FreeCourseYouTube !== "undefined" &&
      typeof global.FreeCourseYouTube.getSiteSettings === "function"
        ? global.FreeCourseYouTube.getSiteSettings()
        : {};

    const siteTitle = escapeHtml(settings.siteTitle || "FreeCourseHub");
    const copyrightText = escapeHtml(settings.copyrightText || "© 2026 FreeCourseHub. All rights reserved.");

    return `
      <div class="fch-footer-container">
        <div class="fch-footer-grid">
          <!-- Section 1: Website Branding -->
          <div class="fch-footer-brand">
            <a class="fch-footer-logo" href="${prefix}index.html">
              <img src="${prefix}image/icons/icon-192x192.png?v=20261225" alt="FreeCourseHub Logo" style="width:30px;height:30px;border-radius:8px;object-fit:contain;vertical-align:middle;"/>
              <span>${siteTitle}</span>
            </a>
            <p class="fch-footer-desc">
              Your destination for finding the best verified free online courses and structured learning paths.
            </p>
          </div>

          <!-- Section 2: Explore -->
          <div class="fch-footer-col">
            <h4 class="fch-footer-heading">Explore</h4>
            <ul class="fch-footer-links">
              <li><a href="${prefix}index.html">Home</a></li>
              <li><a href="${prefix}sections/Courses.html">Courses</a></li>
              <li><a href="${prefix}sections/blog.html">Blog Articles</a></li>
            </ul>
          </div>

          <!-- Section 3: Support -->
          <div class="fch-footer-col">
            <h4 class="fch-footer-heading">Support</h4>
            <ul class="fch-footer-links">
              <li><a href="${prefix}sections/contact.html">Contact Us</a></li>
              <li><a href="${prefix}sections/about.html">About Us</a></li>
              <li><a href="${prefix}sections/privacy-policy.html">Privacy Policy</a></li>
              <li><a href="${prefix}sections/favorites.html">My Learning</a></li>
            </ul>
          </div>

          <!-- Section 4: Connect With Us -->
          <div class="fch-footer-col fch-footer-social-col">
            <h4 class="fch-footer-heading">Connect With Us</h4>
            <div class="fch-footer-socials">
              <a class="fch-soc-pill yt" href="https://www.youtube.com/@munendra-tcm" target="_blank" rel="noopener noreferrer" title="YouTube" aria-label="YouTube"><i class="fab fa-youtube"></i></a>
              <a class="fch-soc-pill gh" href="https://github.com/munendra5singh" target="_blank" rel="noopener noreferrer" title="GitHub" aria-label="GitHub"><i class="fab fa-github"></i></a>
              <a class="fch-soc-pill ig" href="https://www.instagram.com/munendra_tcm?igsh=c3F6aDUxYTVlNmhz" target="_blank" rel="noopener noreferrer" title="Instagram" aria-label="Instagram"><i class="fab fa-instagram"></i></a>
              <a class="fch-soc-pill wa" href="https://wa.me/919105523282" target="_blank" rel="noopener noreferrer" title="WhatsApp" aria-label="WhatsApp"><i class="fab fa-whatsapp"></i></a>
              <a class="fch-soc-pill fb" href="https://www.facebook.com/share/1E47B3eucZ/" target="_blank" rel="noopener noreferrer" title="Facebook" aria-label="Facebook"><i class="fab fa-facebook-f"></i></a>
              <a class="fch-soc-pill li" href="https://www.linkedin.com/in/munendra-singh-7706443b3/" target="_blank" rel="noopener noreferrer" title="LinkedIn" aria-label="LinkedIn"><i class="fab fa-linkedin-in"></i></a>
            </div>
          </div>
        </div>

        <!-- Subtle Divider & Copyright -->
        <div class="fch-footer-divider"></div>
        <div class="fch-footer-legal">
          <p class="fch-footer-copy">${copyrightText}</p>
          <p class="fch-footer-disclaimer">
            All courses and videos belong to their respective owners. We only organize and share free educational links.
          </p>
          <div class="fch-footer-legal-links">
            <a href="${prefix}sections/about.html">About Us</a>
            <span aria-hidden="true">|</span>
            <a href="${prefix}sections/privacy-policy.html">Privacy Policy</a>
          </div>
        </div>

        <!-- Developer Credit Section -->
        <div class="fch-dev-credit">
          <p class="fch-dev-intro">Website Designed &amp; Developed with <span class="fch-dev-heart" aria-label="love">❤️</span> by</p>
          <a class="fch-dev-brand-link" href="https://mswebsolutions.online" target="_blank" rel="noopener noreferrer" aria-label="Visit MS Web Solutions">
            <img src="${prefix}image/ms-web-solutions-logo.jpg" alt="MS Web Solutions - Munendra Singh" class="fch-dev-logo-img" />
            <div class="fch-dev-brand-text-center">
              <strong class="fch-dev-name">MUNENDRA SINGH</strong>
              <span class="fch-dev-sub">WEB SOLUTIONS</span>
            </div>
            <span class="fch-dev-tagline">Crafting Digital Experiences with Creativity.</span>
          </a>
        </div>
      </div>
    `;
  }

  function ensureFooterStylesheet(prefix) {
    if (document.getElementById("fchUniversalFooterCss")) return;
    const link = document.createElement("link");
    link.id = "fchUniversalFooterCss";
    link.rel = "stylesheet";
    link.href = prefix + "css_files/footer.css";
    document.head.appendChild(link);
  }

  function mountUniversalFooter() {
    if (isPrivateAdminPage()) return;

    const prefix = getRootPrefix();
    ensureFooterStylesheet(prefix);
    const existingFooters = Array.from(document.querySelectorAll("footer.site-footer, footer.fch-universal-footer"));

    const footerEl = document.createElement("footer");
    footerEl.className = "fch-universal-footer";
    footerEl.setAttribute("aria-label", "Site Footer");
    footerEl.innerHTML = buildFooterHtml(prefix);

    if (existingFooters.length > 0) {
      // Replace the first footer and remove any accidental duplicates
      existingFooters[0].replaceWith(footerEl);
      for (let i = 1; i < existingFooters.length; i++) {
        existingFooters[i].remove();
      }
    } else {
      const mobileNav = document.getElementById("mobileBottomNav");
      if (mobileNav && mobileNav.parentNode) {
        mobileNav.parentNode.insertBefore(footerEl, mobileNav);
      } else {
        document.body.appendChild(footerEl);
      }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountUniversalFooter);
  } else {
    mountUniversalFooter();
  }

  global.addEventListener("fch:catalog-updated", mountUniversalFooter);
})(window);
