import { db } from "./firebase-config.js";
import {
  collection,
  addDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";

const COOLDOWN_MS = 60 * 1000;
const LAST_SUBMIT_KEY = "fch_feedback_last_ts";
const LAST_MSG_KEY = "fch_feedback_last_hash";
const SUCCESS_MSG = "Thank you for your feedback! Your response has been submitted successfully.";

let selectedRating = null;
let isSubmitting = false;

function isAdminPage() {
  const path = String(window.location.pathname || "").toLowerCase();
  return path.includes("admin-dashboard") || path.includes("admin-login");
}

function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return String(h);
}

function isLikelySpam(text) {
  const s = String(text || "").trim();
  const urlMatches = s.match(/https?:\/\//gi) || [];
  if (urlMatches.length >= 3) return true;
  if (/(.)\1{12,}/.test(s)) return true;
  return false;
}

function buildFeedbackUI() {
  if (isAdminPage() || document.getElementById("fchFeedbackTrigger")) return;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "fchFeedbackTrigger";
  btn.className = "fch-fb-trigger";
  btn.setAttribute("aria-label", "Send website feedback");
  btn.innerHTML = '<i class="fas fa-comment-dots" aria-hidden="true"></i><span>Feedback</span>';

  const overlay = document.createElement("div");
  overlay.id = "fchFeedbackOverlay";
  overlay.className = "fch-fb-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "fchFbTitle");

  overlay.innerHTML = `
    <div class="fch-fb-modal">
      <div class="fch-fb-head">
        <div>
          <h2 id="fchFbTitle"><i class="fas fa-comment-dots"></i> Share Your Feedback</h2>
          <p>Help us improve FreeCourseHub for everyone.</p>
        </div>
        <button type="button" class="fch-fb-close" id="fchFbCloseBtn" aria-label="Close feedback modal">&times;</button>
      </div>

      <form class="fch-fb-form" id="fchFbForm" novalidate>
        <input type="text" id="fchFbHp" name="website_hp" autocomplete="off" tabindex="-1" style="position:absolute; left:-9999px; width:1px; height:1px;" aria-hidden="true" />

        <div class="fch-fb-field">
          <label for="fchFbType">Feedback Type *</label>
          <select id="fchFbType" class="fch-fb-select" required>
            <option value="suggestion">Suggestion</option>
            <option value="bug">Bug Report</option>
            <option value="experience">Website Experience</option>
            <option value="course">Course Related</option>
            <option value="other">Other</option>
          </select>
        </div>

        <div class="fch-fb-row-2">
          <div class="fch-fb-field">
            <label for="fchFbName">Name (Optional)</label>
            <input type="text" id="fchFbName" class="fch-fb-input" maxlength="100" placeholder="Your name" />
          </div>
          <div class="fch-fb-field">
            <label for="fchFbEmail">Email (Optional)</label>
            <input type="email" id="fchFbEmail" class="fch-fb-input" maxlength="160" placeholder="you@example.com" />
          </div>
        </div>

        <div class="fch-fb-field">
          <label>Rating (Optional)</label>
          <div class="fch-fb-stars" id="fchFbStars" role="radiogroup" aria-label="Rating from 1 to 5 stars">
            <button type="button" class="fch-fb-star-btn" data-star="1" aria-label="1 star">&#9733;</button>
            <button type="button" class="fch-fb-star-btn" data-star="2" aria-label="2 stars">&#9733;</button>
            <button type="button" class="fch-fb-star-btn" data-star="3" aria-label="3 stars">&#9733;</button>
            <button type="button" class="fch-fb-star-btn" data-star="4" aria-label="4 stars">&#9733;</button>
            <button type="button" class="fch-fb-star-btn" data-star="5" aria-label="5 stars">&#9733;</button>
            <button type="button" class="fch-fb-clear-rating" id="fchFbClearRating" style="display:none;">Clear</button>
          </div>
        </div>

        <div class="fch-fb-field">
          <label for="fchFbMessage">Feedback Message *</label>
          <textarea id="fchFbMessage" class="fch-fb-textarea" minlength="5" maxlength="1500" required placeholder="Tell us what you liked, found broken, or want improved..."></textarea>
          <div class="fch-fb-meta-row">
            <span>Minimum 5 characters</span>
            <span id="fchFbCharCount">0 / 1500</span>
          </div>
        </div>

        <div class="fch-fb-field">
          <label for="fchFbPageUrl">Current Page URL</label>
          <input type="text" id="fchFbPageUrl" class="fch-fb-input" readonly />
        </div>

        <div class="fch-fb-alert" id="fchFbAlert" role="alert"></div>

        <div class="fch-fb-actions">
          <button type="button" class="fch-fb-btn fch-fb-btn-sec" id="fchFbCancelBtn">Cancel</button>
          <button type="submit" class="fch-fb-btn fch-fb-btn-pri" id="fchFbSubmitBtn">
            <i class="fas fa-paper-plane"></i> <span>Submit Feedback</span>
          </button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(overlay);

  const form = overlay.querySelector("#fchFbForm");
  const msgEl = overlay.querySelector("#fchFbMessage");
  const countEl = overlay.querySelector("#fchFbCharCount");
  const urlEl = overlay.querySelector("#fchFbPageUrl");
  const alertEl = overlay.querySelector("#fchFbAlert");
  const submitBtn = overlay.querySelector("#fchFbSubmitBtn");
  const clearRatingBtn = overlay.querySelector("#fchFbClearRating");
  const starBtns = overlay.querySelectorAll(".fch-fb-star-btn");

  const showAlert = (text, kind) => {
    alertEl.textContent = text;
    alertEl.className = `fch-fb-alert ${kind}`;
  };

  const clearAlert = () => {
    alertEl.textContent = "";
    alertEl.className = "fch-fb-alert";
  };

  const updateStars = (val) => {
    selectedRating = val;
    starBtns.forEach((s) => {
      const n = Number(s.getAttribute("data-star"));
      s.classList.toggle("active", Boolean(val && n <= val));
    });
    clearRatingBtn.style.display = val ? "inline" : "none";
  };

  const openModal = () => {
    clearAlert();
    urlEl.value = window.location.href.slice(0, 500);
    overlay.classList.add("active");
    overlay.querySelector("#fchFbType").focus();
  };

  const closeModal = () => {
    overlay.classList.remove("active");
  };

  btn.addEventListener("click", openModal);

  const syncPositionAboveMenu = () => {
    const menuBtn =
      document.getElementById("openDrawerBtn") ||
      document.getElementById("mobileMenuTrigger") ||
      document.querySelector('.mobile-bottom-nav button[title="Menu"], .mobile-bottom-nav .mobile-nav-item:last-child');
    const bottomNav = document.getElementById("mobileBottomNav") || document.querySelector(".mobile-bottom-nav");

    const target = (menuBtn && menuBtn.getBoundingClientRect().height > 0)
      ? menuBtn
      : (bottomNav && bottomNav.getBoundingClientRect().height > 0 ? bottomNav : null);

    if (target && window.innerWidth <= 900) {
      const rect = target.getBoundingClientRect();
      const gap = 12;
      const bottomPx = Math.max(12, Math.round(window.innerHeight - rect.top + gap));
      const rightPx = Math.max(12, Math.round(window.innerWidth - rect.right));
      btn.style.bottom = `${bottomPx}px`;
      btn.style.right = `${rightPx}px`;
    } else {
      btn.style.bottom = "";
      btn.style.right = "";
    }
  };

  syncPositionAboveMenu();
  window.addEventListener("resize", syncPositionAboveMenu, { passive: true });
  window.addEventListener("scroll", syncPositionAboveMenu, { passive: true });
  if (typeof ResizeObserver !== "undefined") {
    const ro = new ResizeObserver(syncPositionAboveMenu);
    ro.observe(document.body);
    const navEl = document.getElementById("mobileBottomNav") || document.querySelector(".mobile-bottom-nav");
    if (navEl) ro.observe(navEl);
  }
  overlay.querySelector("#fchFbCloseBtn").addEventListener("click", closeModal);
  overlay.querySelector("#fchFbCancelBtn").addEventListener("click", closeModal);
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && overlay.classList.contains("active")) closeModal();
  });

  starBtns.forEach((s) => {
    s.addEventListener("click", () => updateStars(Number(s.getAttribute("data-star"))));
  });
  clearRatingBtn.addEventListener("click", () => updateStars(null));

  msgEl.addEventListener("input", () => {
    countEl.textContent = `${msgEl.value.length} / 1500`;
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    clearAlert();

    const hp = (overlay.querySelector("#fchFbHp").value || "").trim();
    if (hp) {
      showAlert(SUCCESS_MSG, "success");
      return;
    }

    const type = overlay.querySelector("#fchFbType").value;
    const name = (overlay.querySelector("#fchFbName").value || "").trim();
    const email = (overlay.querySelector("#fchFbEmail").value || "").trim();
    const message = (msgEl.value || "").trim();
    const pageUrl = (urlEl.value || window.location.href).slice(0, 500);

    if (!type) {
      showAlert("Please select a feedback type.", "error");
      return;
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAlert("Please enter a valid email address or leave it blank.", "error");
      return;
    }
    if (message.length < 5) {
      showAlert("Please enter at least 5 characters in your feedback message.", "error");
      return;
    }
    if (isLikelySpam(message)) {
      showAlert("Your message looks like spam. Please remove excessive links or repeated characters.", "error");
      return;
    }

    try {
      const lastTs = Number(localStorage.getItem(LAST_SUBMIT_KEY) || 0);
      if (lastTs && Date.now() - lastTs < COOLDOWN_MS) {
        const waitSec = Math.ceil((COOLDOWN_MS - (Date.now() - lastTs)) / 1000);
        showAlert(`Please wait ${waitSec}s before submitting another feedback.`, "error");
        return;
      }
      const msgHash = simpleHash(`${type}|${message}`);
      if (sessionStorage.getItem(LAST_MSG_KEY) === msgHash) {
        showAlert("You have already submitted this feedback.", "error");
        return;
      }
    } catch (err) {}

    isSubmitting = true;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> <span>Submitting...</span>';

    try {
      await addDoc(collection(db, "feedback"), {
        type,
        name: name.slice(0, 100),
        email: email.slice(0, 160),
        message: message.slice(0, 1500),
        rating: selectedRating ? Number(selectedRating) : null,
        pageUrl,
        status: "unread",
        createdAt: serverTimestamp(),
        source: "website"
      });

      try {
        localStorage.setItem(LAST_SUBMIT_KEY, String(Date.now()));
        sessionStorage.setItem(LAST_MSG_KEY, simpleHash(`${type}|${message}`));
      } catch (err) {}

      form.reset();
      updateStars(null);
      countEl.textContent = "0 / 1500";
      urlEl.value = window.location.href.slice(0, 500);
      showAlert(SUCCESS_MSG, "success");
    } catch (err) {
      showAlert((err && err.message) || "Unable to submit feedback right now. Please try again.", "error");
    } finally {
      isSubmitting = false;
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<i class="fas fa-paper-plane"></i> <span>Submit Feedback</span>';
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", buildFeedbackUI);
} else {
  buildFeedbackUI();
}
