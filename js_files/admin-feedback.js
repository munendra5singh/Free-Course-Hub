(function (global) {
  "use strict";

  const PAGE_SIZE = 15;
  let feedbackCache = [];
  let visibleLimit = PAGE_SIZE;
  let unsubFeedback = null;
  let currentModalItem = null;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg, type) {
    const toast = document.getElementById("admToast");
    if (!toast) return;
    const textEl = document.getElementById("admToastText");
    const iconEl = document.getElementById("admToastIcon");
    if (textEl) textEl.textContent = msg;
    if (iconEl) iconEl.className = type === "error" ? "fas fa-circle-exclamation" : "fas fa-circle-check";
    toast.className = "adm-toast show" + (type === "error" ? " error" : "");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function toMs(val) {
    if (!val) return 0;
    if (typeof val.toMillis === "function") return val.toMillis();
    if (typeof val.seconds === "number") return val.seconds * 1000;
    const p = Date.parse(String(val));
    return Number.isNaN(p) ? 0 : p;
  }

  function typeLabel(type) {
    const map = {
      suggestion: "Suggestion",
      bug: "Bug Report",
      experience: "Website Experience",
      course: "Course Related",
      other: "Other"
    };
    return map[type] || "Other";
  }

  function formatStars(rating) {
    const r = Number(rating || 0);
    if (!r || r < 1 || r > 5) return "—";
    return "★".repeat(r) + "☆".repeat(5 - r);
  }

  function updateKPIs() {
    const total = feedbackCache.length;
    let unread = 0;
    let read = 0;
    let ratingSum = 0;
    let ratingCount = 0;

    feedbackCache.forEach((f) => {
      if (f.status === "read") read += 1;
      else unread += 1;
      const r = Number(f.rating);
      if (r >= 1 && r <= 5) {
        ratingSum += r;
        ratingCount += 1;
      }
    });

    const avg = ratingCount ? (ratingSum / ratingCount).toFixed(1) : "—";
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v);
    };
    setTxt("admFbTotal", total);
    setTxt("admFbUnread", unread);
    setTxt("admFbRead", read);
    setTxt("admFbAvgRating", ratingCount ? `${avg} / 5` : "—");

    const badge = document.getElementById("admFeedbackUnreadBadge");
    if (badge) {
      badge.textContent = String(unread);
      badge.style.display = unread > 0 ? "inline-flex" : "none";
    }
  }

  function getFilteredList() {
    const q = (document.getElementById("admFbSearch")?.value || "").trim().toLowerCase();
    const typeFilter = document.getElementById("admFbTypeFilter")?.value || "all";
    const statusFilter = document.getElementById("admFbStatusFilter")?.value || "all";
    const dateFilter = document.getElementById("admFbDateFilter")?.value || "all";
    const now = Date.now();

    return feedbackCache.filter((f) => {
      if (typeFilter !== "all" && f.type !== typeFilter) return false;
      const st = f.status === "read" ? "read" : "unread";
      if (statusFilter !== "all" && st !== statusFilter) return false;

      if (dateFilter !== "all") {
        const ms = toMs(f.createdAt);
        if (!ms) return false;
        const ageDays = (now - ms) / 86400000;
        if (dateFilter === "today" && ageDays > 1) return false;
        if (dateFilter === "7d" && ageDays > 7) return false;
        if (dateFilter === "30d" && ageDays > 30) return false;
      }

      if (q) {
        const hay = `${f.name || ""} ${f.email || ""} ${f.message || ""} ${f.pageUrl || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderTable() {
    updateKPIs();
    const tbody = document.getElementById("admFbTableBody");
    const loadMoreBtn = document.getElementById("admFbLoadMoreBtn");
    if (!tbody) return;

    const filtered = getFilteredList();
    const slice = filtered.slice(0, visibleLimit);

    if (!slice.length) {
      tbody.innerHTML = '<tr><td colspan="8" style="border:none; padding:0;"><div class="adm-fb-empty"><i class="fas fa-inbox" style="font-size:22px; margin-bottom:6px; display:block; opacity:0.6;"></i>No feedback submissions match your filters.</div></td></tr>';
      if (loadMoreBtn) loadMoreBtn.style.display = "none";
      return;
    }

    tbody.innerHTML = slice.map((f) => {
      const isRead = f.status === "read";
      const ms = toMs(f.createdAt);
      const dateStr = ms ? new Date(ms).toLocaleString() : "Pending";
      const safeName = escapeHtml(f.name || "Anonymous");
      const safeUrl = escapeHtml(f.pageUrl || "");
      const toggleLabel = isRead ? "Mark Unread" : "Mark Read";
      return `
        <tr class="${isRead ? "" : "is-unread"}" data-id="${escapeHtml(f.id)}">
          <td data-label="Visitor">${safeName}${f.email ? `<div style="font-size:11.5px; color:var(--adm-text-muted);">${escapeHtml(f.email)}</div>` : ""}</td>
          <td data-label="Type"><span class="adm-pill adm-pill-brand">${escapeHtml(typeLabel(f.type))}</span></td>
          <td data-label="Message"><div class="adm-fb-msg-preview" title="${escapeHtml(f.message)}">${escapeHtml(f.message)}</div></td>
          <td data-label="Rating"><span class="adm-fb-stars-txt">${formatStars(f.rating)}</span></td>
          <td data-label="Page URL">${safeUrl ? `<a class="adm-fb-url" href="${safeUrl}" target="_blank" rel="noopener noreferrer" title="${safeUrl}">${safeUrl}</a>` : "—"}</td>
          <td data-label="Date" style="white-space:nowrap;">${escapeHtml(dateStr)}</td>
          <td data-label="Status"><span class="adm-pill ${isRead ? "adm-pill-muted" : "adm-pill-warning"}">${isRead ? "Read" : "Unread"}</span></td>
          <td data-label="Actions">
            <div class="adm-fb-actions">
              <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-act="view"><i class="fas fa-eye"></i> <span>View</span></button>
              <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-act="toggle-status"><i class="fas fa-check"></i> <span>${toggleLabel}</span></button>
              <button type="button" class="adm-btn adm-btn-danger adm-btn-sm" data-act="delete"><i class="fas fa-trash"></i></button>
            </div>
          </td>
        </tr>
      `;
    }).join("");

    if (loadMoreBtn) {
      loadMoreBtn.style.display = filtered.length > visibleLimit ? "inline-flex" : "none";
    }
  }

  function openDetailModal(item) {
    currentModalItem = item;
    const modal = document.getElementById("admFeedbackViewModal");
    const body = document.getElementById("admFbModalBody");
    const toggleBtn = document.getElementById("admFbModalToggleBtn");
    if (!modal || !body) return;

    const ms = toMs(item.createdAt);
    const isRead = item.status === "read";
    const safeUrl = escapeHtml(item.pageUrl || "");

    body.innerHTML = `
      <div style="display:grid; gap:10px; font-size:13.5px;">
        <div style="display:flex; flex-wrap:wrap; gap:8px; align-items:center;">
          <span class="adm-pill adm-pill-brand">${escapeHtml(typeLabel(item.type))}</span>
          <span class="adm-pill ${isRead ? "adm-pill-muted" : "adm-pill-warning"}">${isRead ? "Read" : "Unread"}</span>
          <span class="adm-fb-stars-txt">${formatStars(item.rating)}</span>
        </div>
        <div><strong>Visitor:</strong> ${escapeHtml(item.name || "Anonymous")} ${item.email ? `(${escapeHtml(item.email)})` : ""}</div>
        <div><strong>Submitted:</strong> ${escapeHtml(ms ? new Date(ms).toLocaleString() : "Just now")}</div>
        <div><strong>Page URL:</strong> ${safeUrl ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="word-break:break-all; color:var(--adm-brand);">${safeUrl}</a>` : "—"}</div>
        <div style="background:var(--adm-surface-alt); border:1px solid var(--adm-border); border-radius:10px; padding:12px; white-space:pre-wrap; line-height:1.55;">${escapeHtml(item.message || "")}</div>
      </div>
    `;

    if (toggleBtn) {
      toggleBtn.textContent = isRead ? "Mark as Unread" : "Mark as Read";
    }
    modal.style.display = "flex";
  }

  function closeDetailModal() {
    const modal = document.getElementById("admFeedbackViewModal");
    if (modal) modal.style.display = "none";
    currentModalItem = null;
  }

  function bindUI() {
    ["admFbSearch", "admFbTypeFilter", "admFbStatusFilter", "admFbDateFilter"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", () => {
        visibleLimit = PAGE_SIZE;
        renderTable();
      });
      document.getElementById(id)?.addEventListener("change", () => {
        visibleLimit = PAGE_SIZE;
        renderTable();
      });
    });

    document.getElementById("admFbLoadMoreBtn")?.addEventListener("click", () => {
      visibleLimit += PAGE_SIZE;
      renderTable();
    });

    document.getElementById("admFbCloseModalBtn")?.addEventListener("click", closeDetailModal);
    document.getElementById("admFeedbackViewModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "admFeedbackViewModal") closeDetailModal();
    });

    document.getElementById("admFbModalToggleBtn")?.addEventListener("click", async () => {
      if (!currentModalItem) return;
      const next = currentModalItem.status === "read" ? "unread" : "read";
      try {
        await global.FCHAdminDB.updateFeedbackStatus(currentModalItem.id, next);
        currentModalItem.status = next;
        openDetailModal(currentModalItem);
        showToast(`Feedback marked as ${next}.`);
      } catch (err) {
        showToast((err && err.message) || "Failed to update status.", "error");
      }
    });

    document.getElementById("admFbModalDeleteBtn")?.addEventListener("click", async () => {
      if (!currentModalItem) return;
      if (!global.confirm("Delete this feedback submission permanently?")) return;
      try {
        await global.FCHAdminDB.deleteFeedback(currentModalItem.id);
        closeDetailModal();
        showToast("Feedback deleted.");
      } catch (err) {
        showToast((err && err.message) || "Failed to delete feedback.", "error");
      }
    });

    document.getElementById("admFbTableBody")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-act]");
      const row = e.target.closest("tr[data-id]");
      if (!btn || !row) return;
      const id = row.getAttribute("data-id");
      const item = feedbackCache.find((x) => x.id === id);
      if (!item) return;
      const act = btn.getAttribute("data-act");

      if (act === "view") {
        openDetailModal(item);
      } else if (act === "toggle-status") {
        const next = item.status === "read" ? "unread" : "read";
        try {
          await global.FCHAdminDB.updateFeedbackStatus(id, next);
          showToast(`Feedback marked as ${next}.`);
        } catch (err) {
          showToast((err && err.message) || "Status update failed.", "error");
        }
      } else if (act === "delete") {
        if (!global.confirm("Delete this feedback submission permanently?")) return;
        try {
          await global.FCHAdminDB.deleteFeedback(id);
          showToast("Feedback deleted.");
        } catch (err) {
          showToast((err && err.message) || "Delete failed.", "error");
        }
      }
    });

    document.getElementById("admLogoutBtn")?.addEventListener("click", () => {
      if (typeof unsubFeedback === "function") {
        unsubFeedback();
        unsubFeedback = null;
      }
    });
    window.addEventListener("beforeunload", () => {
      if (typeof unsubFeedback === "function") {
        unsubFeedback();
        unsubFeedback = null;
      }
    });
  }

  function startRealtimeSubscription() {
    if (unsubFeedback) return;
    const wait = () => {
      if (global.FCHAdminDB && typeof global.FCHAdminDB.subscribeFeedback === "function") {
        unsubFeedback = global.FCHAdminDB.subscribeFeedback((list) => {
          feedbackCache = list || [];
          renderTable();
        });
      } else {
        setTimeout(wait, 150);
      }
    };
    wait();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bindUI();
      startRealtimeSubscription();
    });
  } else {
    bindUI();
    startRealtimeSubscription();
  }
})(window);
