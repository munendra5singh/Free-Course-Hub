import { buildAnnouncementMarkup, escapeHtml } from "./announcement-template.js";

const global = window;

  let announcementsCache = [];
  let activeFilter = "all";
  let searchQuery = "";
  let unsubAnnouncements = null;

  function showToast(msg, type) {
    const toast = document.getElementById("admToast");
    if (!toast) return;
    const textEl = document.getElementById("admToastText");
    const iconEl = document.getElementById("admToastIcon");
    if (textEl) {
      textEl.textContent = msg;
    } else {
      toast.textContent = msg;
    }
    if (iconEl) {
      iconEl.className = type === "error" ? "fas fa-circle-exclamation" : "fas fa-circle-check";
    }
    toast.className = "adm-toast show" + (type === "error" ? " error" : "");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => toast.classList.remove("show"), 3200);
  }

  function toMs(val, iso) {
    if (val && typeof val.toMillis === "function") return val.toMillis();
    if (val && typeof val.seconds === "number") return val.seconds * 1000;
    if (iso) {
      const p = Date.parse(iso);
      if (!Number.isNaN(p)) return p;
    }
    return 0;
  }

  function toLocalInputValue(ms) {
    if (!ms) return "";
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getEffectiveStatus(ann) {
    const raw = ann.status || "draft";
    const now = Date.now();
    const startMs = toMs(ann.startAt, ann.startAtIso);
    const expMs = toMs(ann.expiresAt, ann.expiresAtIso);
    if (raw === "expired" || (expMs > 0 && expMs <= now && raw !== "draft")) return "expired";
    if (raw === "scheduled" && startMs > 0 && startMs <= now) return "published";
    return raw;
  }

  function updateKPIs() {
    const counts = { all: announcementsCache.length, published: 0, scheduled: 0, draft: 0, expired: 0 };
    announcementsCache.forEach((a) => {
      const st = getEffectiveStatus(a);
      if (counts[st] !== undefined) counts[st] += 1;
    });
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v);
    };
    setTxt("admAnnCountAll", counts.all);
    setTxt("admAnnCountPublished", counts.published);
    setTxt("admAnnCountScheduled", counts.scheduled);
    setTxt("admAnnCountDraft", counts.draft);
    setTxt("admAnnCountExpired", counts.expired);
  }

  function readFormData(overrideStatus) {
    const title = (document.getElementById("admAnnTitle")?.value || "").trim();
    const description = (document.getElementById("admAnnDesc")?.value || "").trim();
    const type = document.getElementById("admAnnType")?.value || "Website Update";
    const displayStyle = document.getElementById("admAnnStyle")?.value || "bar";
    const status = overrideStatus || document.getElementById("admAnnStatus")?.value || "draft";
    const buttonText = (document.getElementById("admAnnBtnText")?.value || "").trim();
    const buttonUrl = (document.getElementById("admAnnBtnUrl")?.value || "").trim();
    const backgroundColor = (document.getElementById("admAnnBgColorHex")?.value || "#4f46e5").trim();
    const textColor = (document.getElementById("admAnnTextColorHex")?.value || "#ffffff").trim();
    const startVal = document.getElementById("admAnnStartAt")?.value || "";
    const expVal = document.getElementById("admAnnExpiresAt")?.value || "";
    const imageUrl = (document.getElementById("admAnnImageUrl")?.value || "").trim();

    return {
      id: (document.getElementById("admAnnEditId")?.value || "").trim(),
      title,
      description,
      type,
      displayStyle,
      status,
      buttonText,
      buttonUrl,
      backgroundColor,
      textColor,
      startAtIso: startVal ? new Date(startVal).toISOString() : "",
      expiresAtIso: expVal ? new Date(expVal).toISOString() : "",
      imageUrl
    };
  }

  function resetForm() {
    const form = document.getElementById("admAnnForm");
    if (form) form.reset();
    const editId = document.getElementById("admAnnEditId");
    if (editId) editId.value = "";
    const titleEl = document.getElementById("admAnnFormTitle");
    if (titleEl) titleEl.innerHTML = '<i class="fas fa-plus-circle"></i> Create New Announcement';
    const pubBtn = document.getElementById("admAnnPublishBtn");
    if (pubBtn) pubBtn.innerHTML = '<i class="fas fa-paper-plane"></i> <span>Publish Announcement</span>';
    const bg = document.getElementById("admAnnBgColor");
    const bgHex = document.getElementById("admAnnBgColorHex");
    const fg = document.getElementById("admAnnTextColor");
    const fgHex = document.getElementById("admAnnTextColorHex");
    if (bg) bg.value = "#4f46e5";
    if (bgHex) bgHex.value = "#4f46e5";
    if (fg) fg.value = "#ffffff";
    if (fgHex) fgHex.value = "#ffffff";
    const prevWrap = document.getElementById("admAnnImagePreviewWrap");
    if (prevWrap) prevWrap.style.display = "none";
    const statusEl = document.getElementById("admAnnImageStatus");
    if (statusEl) statusEl.textContent = "";
  }

  function loadIntoForm(ann, asDuplicate = false) {
    const form = document.getElementById("admAnnForm");
    const toggleBtn = document.getElementById("admAnnToggleFormBtn");
    if (form) form.classList.remove("is-collapsed");
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", "true");
      toggleBtn.innerHTML = '<i class="fas fa-chevron-up"></i> <span>Collapse</span>';
    }
    document.getElementById("admAnnEditId").value = asDuplicate ? "" : (ann.id || "");
    document.getElementById("admAnnTitle").value = asDuplicate ? `${ann.title || ""} (Copy)` : (ann.title || "");
    document.getElementById("admAnnDesc").value = ann.description || "";
    document.getElementById("admAnnType").value = ann.type || "Website Update";
    document.getElementById("admAnnStyle").value = ann.displayStyle || "bar";
    document.getElementById("admAnnStatus").value = asDuplicate ? "draft" : (ann.status || "draft");
    document.getElementById("admAnnBtnText").value = ann.buttonText || "";
    document.getElementById("admAnnBtnUrl").value = ann.buttonUrl || "";
    const bgColor = ann.backgroundColor || "#4f46e5";
    const txtColor = ann.textColor || "#ffffff";
    document.getElementById("admAnnBgColor").value = bgColor;
    document.getElementById("admAnnBgColorHex").value = bgColor;
    document.getElementById("admAnnTextColor").value = txtColor;
    document.getElementById("admAnnTextColorHex").value = txtColor;
    document.getElementById("admAnnStartAt").value = toLocalInputValue(toMs(ann.startAt, ann.startAtIso));
    document.getElementById("admAnnExpiresAt").value = toLocalInputValue(toMs(ann.expiresAt, ann.expiresAtIso));
    document.getElementById("admAnnImageUrl").value = ann.imageUrl || "";

    const prevWrap = document.getElementById("admAnnImagePreviewWrap");
    const prevImg = document.getElementById("admAnnImagePreview");
    if (ann.imageUrl && prevWrap && prevImg) {
      prevImg.src = ann.imageUrl;
      prevWrap.style.display = "block";
    } else if (prevWrap) {
      prevWrap.style.display = "none";
    }

    const titleEl = document.getElementById("admAnnFormTitle");
    if (titleEl) {
      titleEl.innerHTML = asDuplicate
        ? '<i class="fas fa-copy"></i> Duplicate Announcement'
        : '<i class="fas fa-edit"></i> Edit Announcement';
    }
    const pubBtn = document.getElementById("admAnnPublishBtn");
    if (pubBtn) {
      pubBtn.innerHTML = asDuplicate
        ? '<i class="fas fa-paper-plane"></i> <span>Publish Announcement</span>'
        : '<i class="fas fa-save"></i> <span>Update &amp; Publish</span>';
    }
    document.getElementById("admAnnFormCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderPreviewModal(ann) {
    const modal = document.getElementById("admAnnPreviewModal");
    const stage = document.getElementById("admAnnPreviewStage");
    if (!modal || !stage) return;

    const markup = buildAnnouncementMarkup(ann);
    if (ann && ann.displayStyle === "popup") {
      stage.innerHTML = `<div style="display:flex; justify-content:center; padding:8px 0;">${markup}</div>`;
    } else {
      stage.innerHTML = markup;
    }

    // Wire preview close button inside the previewed component to close the preview modal
    stage.querySelectorAll(".fch-ann-popup-close, .fch-ann-close-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        modal.style.display = "none";
      });
    });

    // Prevent preview CTA links from navigating away from Admin Panel
    stage.querySelectorAll("a").forEach((link) => {
      link.addEventListener("click", (e) => {
        e.preventDefault();
        showToast("Preview link: " + link.getAttribute("href"));
      });
    });

    modal.style.display = "flex";
  }

  function renderList() {
    updateKPIs();
    const listEl = document.getElementById("admAnnList");
    if (!listEl) return;

    const filtered = announcementsCache.filter((a) => {
      const eff = getEffectiveStatus(a);
      if (activeFilter !== "all" && eff !== activeFilter) return false;
      if (searchQuery) {
        const hay = `${a.title || ""} ${a.description || ""} ${a.type || ""} ${a.displayStyle || ""}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    if (!filtered.length) {
      listEl.innerHTML = '<p style="color:var(--adm-text-muted); font-size:13.5px;">No announcements found for this filter.</p>';
      return;
    }

    const badgeClass = (st) => {
      if (st === "published") return "adm-pill-success";
      if (st === "scheduled") return "adm-pill-warning";
      if (st === "expired") return "adm-pill-danger";
      return "adm-pill-muted";
    };

    listEl.innerHTML = filtered.map((a) => {
      const eff = getEffectiveStatus(a);
      const createdMs = toMs(a.createdAt, a.createdAtIso);
      const startMs = toMs(a.startAt, a.startAtIso);
      const expMs = toMs(a.expiresAt, a.expiresAtIso);
      const toggleLabel = eff === "published" ? "Unpublish" : "Publish";
      return `
        <div class="adm-item-row adm-ann-item" data-id="${escapeHtml(a.id)}">
          <div class="adm-item-info" style="min-width:0; flex:1;">
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:6px;">
              <h4 style="margin:0;">${escapeHtml(a.title)}</h4>
              <span class="adm-pill ${badgeClass(eff)}">${escapeHtml(eff.toUpperCase())}</span>
              <span class="adm-pill adm-pill-muted">${escapeHtml(a.displayStyle || "bar")}</span>
              <span class="adm-pill adm-pill-muted">${escapeHtml(a.type || "Website Update")}</span>
            </div>
            <p style="margin:0 0 6px; font-size:13px; color:var(--adm-text-muted);">${escapeHtml(a.description || "")}</p>
            <div class="adm-item-meta" style="font-size:12px; color:var(--adm-text-muted); display:flex; flex-wrap:wrap; gap:10px;">
              ${createdMs ? `<span>Created: ${escapeHtml(new Date(createdMs).toLocaleDateString())}</span>` : ""}
              ${startMs ? `<span>Start: ${escapeHtml(new Date(startMs).toLocaleString())}</span>` : "<span>Start: Immediate</span>"}
              ${expMs ? `<span>Expires: ${escapeHtml(new Date(expMs).toLocaleString())}</span>` : "<span>No Expiry</span>"}
            </div>
          </div>
          <div class="adm-item-actions adm-ann-item-actions">
            <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-act="preview"><i class="fas fa-eye"></i> <span>Preview</span></button>
            <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-act="edit"><i class="fas fa-edit"></i> <span>Edit</span></button>
            <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-act="toggle-publish"><i class="fas fa-power-off"></i> <span>${toggleLabel}</span></button>
            <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-act="duplicate"><i class="fas fa-copy"></i> <span>Duplicate</span></button>
            <button type="button" class="adm-btn adm-btn-danger adm-btn-sm" data-act="delete"><i class="fas fa-trash"></i> <span>Delete</span></button>
          </div>
        </div>
      `;
    }).join("");
  }

  async function saveFromForm(overrideStatus) {
    if (!global.FCHAdminDB || typeof global.FCHAdminDB.saveAnnouncement !== "function") {
      showToast("Database connection not ready yet.", "error");
      return;
    }
    const data = readFormData(overrideStatus);
    if (!data.title) {
      showToast("Please enter an Announcement Title.", "error");
      return;
    }
    if (data.buttonUrl && !/^(https?:\/\/|\/|\.\/|\.\.\/|#|sections\/|roadmap\/)/i.test(data.buttonUrl)) {
      showToast("Please enter a valid Button URL (starting with https://, http://, or a relative path).", "error");
      return;
    }
    if (data.startAtIso && data.expiresAtIso && Date.parse(data.expiresAtIso) <= Date.parse(data.startAtIso)) {
      showToast("Expiry Date & Time must be after Start Date & Time.", "error");
      return;
    }
    if (data.status === "scheduled" && !data.startAtIso) {
      showToast("Please select a Start Date & Time for a scheduled announcement.", "error");
      return;
    }
    try {
      await global.FCHAdminDB.saveAnnouncement(data.id || null, data);
      showToast(`Announcement saved (${data.status}).`);
      resetForm();
    } catch (err) {
      showToast(err && err.message ? err.message : "Failed to save announcement.", "error");
    }
  }

  function bindUI() {
    const bgPicker = document.getElementById("admAnnBgColor");
    const bgHex = document.getElementById("admAnnBgColorHex");
    const fgPicker = document.getElementById("admAnnTextColor");
    const fgHex = document.getElementById("admAnnTextColorHex");
    bgPicker?.addEventListener("input", () => { if (bgHex) bgHex.value = bgPicker.value; });
    bgHex?.addEventListener("input", () => { if (/^#[0-9a-fA-F]{6}$/.test(bgHex.value) && bgPicker) bgPicker.value = bgHex.value; });
    fgPicker?.addEventListener("input", () => { if (fgHex) fgHex.value = fgPicker.value; });
    fgHex?.addEventListener("input", () => { if (/^#[0-9a-fA-F]{6}$/.test(fgHex.value) && fgPicker) fgPicker.value = fgHex.value; });

    document.getElementById("admAnnToggleFormBtn")?.addEventListener("click", () => {
      const form = document.getElementById("admAnnForm");
      const btn = document.getElementById("admAnnToggleFormBtn");
      if (!form) return;
      const collapsed = form.classList.toggle("is-collapsed");
      if (btn) {
        btn.setAttribute("aria-expanded", String(!collapsed));
        btn.innerHTML = collapsed ? '<i class="fas fa-chevron-down"></i> <span>Expand</span>' : '<i class="fas fa-chevron-up"></i> <span>Collapse</span>';
      }
    });

    document.getElementById("admAnnNewBtn")?.addEventListener("click", () => {
      resetForm();
      const form = document.getElementById("admAnnForm");
      const btn = document.getElementById("admAnnToggleFormBtn");
      if (form) form.classList.remove("is-collapsed");
      if (btn) {
        btn.setAttribute("aria-expanded", "true");
        btn.innerHTML = '<i class="fas fa-chevron-up"></i> <span>Collapse</span>';
      }
      document.getElementById("admAnnFormCard")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.getElementById("admAnnCancelBtn")?.addEventListener("click", resetForm);
    document.getElementById("admAnnPreviewBtn")?.addEventListener("click", () => renderPreviewModal(readFormData()));
    document.getElementById("admAnnClosePreviewBtn")?.addEventListener("click", () => {
      const m = document.getElementById("admAnnPreviewModal");
      if (m) m.style.display = "none";
    });
    document.getElementById("admAnnPreviewModal")?.addEventListener("click", (e) => {
      if (e.target && e.target.id === "admAnnPreviewModal") {
        e.target.style.display = "none";
      }
    });

    document.getElementById("admAnnSaveDraftBtn")?.addEventListener("click", () => saveFromForm("draft"));
    document.getElementById("admAnnScheduleBtn")?.addEventListener("click", () => saveFromForm("scheduled"));
    document.getElementById("admAnnForm")?.addEventListener("submit", (e) => {
      e.preventDefault();
      saveFromForm("published");
    });

    // Image upload via existing GitHub/Worker uploadImage helper
    document.getElementById("admAnnImageFile")?.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const statusEl = document.getElementById("admAnnImageStatus");
      if (!global.FCHAdminDB || typeof global.FCHAdminDB.uploadImage !== "function") {
        showToast("Image upload helper unavailable.", "error");
        return;
      }
      if (statusEl) statusEl.textContent = "Validating & uploading image...";
      try {
        const res = await global.FCHAdminDB.uploadImage(file, "banners", "announcement", (msg) => {
          if (statusEl) statusEl.textContent = msg;
        });
        document.getElementById("admAnnImageUrl").value = res.url;
        const prevWrap = document.getElementById("admAnnImagePreviewWrap");
        const prevImg = document.getElementById("admAnnImagePreview");
        if (prevWrap && prevImg) {
          prevImg.src = res.url;
          prevWrap.style.display = "block";
        }
        if (statusEl) statusEl.textContent = "Image uploaded successfully.";
        showToast("Announcement image uploaded.");
      } catch (err) {
        if (statusEl) statusEl.textContent = err && err.message ? err.message : "Upload failed.";
        showToast(err && err.message ? err.message : "Image upload failed.", "error");
      }
    });

    document.getElementById("admAnnImageUrl")?.addEventListener("input", (e) => {
      const url = e.target.value.trim();
      const prevWrap = document.getElementById("admAnnImagePreviewWrap");
      const prevImg = document.getElementById("admAnnImagePreview");
      if (url && prevWrap && prevImg) {
        prevImg.src = url;
        prevWrap.style.display = "block";
      } else if (prevWrap) {
        prevWrap.style.display = "none";
      }
    });

    document.getElementById("admAnnImageClearBtn")?.addEventListener("click", () => {
      document.getElementById("admAnnImageUrl").value = "";
      document.getElementById("admAnnImageFile").value = "";
      document.getElementById("admAnnImagePreviewWrap").style.display = "none";
      document.getElementById("admAnnImageStatus").textContent = "";
    });

    // Filter tabs & search
    document.getElementById("admAnnFilterTabs")?.addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-filter]");
      if (!btn) return;
      activeFilter = btn.getAttribute("data-filter") || "all";
      document.querySelectorAll("#admAnnFilterTabs button").forEach((b) => {
        b.className = b === btn ? "adm-btn adm-btn-primary adm-btn-sm" : "adm-btn adm-btn-secondary adm-btn-sm";
      });
      renderList();
    });

    document.getElementById("admAnnSearch")?.addEventListener("input", (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderList();
    });

    // List row actions
    document.getElementById("admAnnList")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("button[data-act]");
      const row = e.target.closest(".adm-item-row[data-id]");
      if (!btn || !row) return;
      const id = row.getAttribute("data-id");
      const ann = announcementsCache.find((x) => x.id === id);
      if (!ann) return;
      const act = btn.getAttribute("data-act");

      if (act === "preview") {
        renderPreviewModal(ann);
      } else if (act === "edit") {
        loadIntoForm(ann, false);
      } else if (act === "duplicate") {
        loadIntoForm(ann, true);
      } else if (act === "toggle-publish") {
        const eff = getEffectiveStatus(ann);
        const nextStatus = eff === "published" ? "draft" : "published";
        try {
          await global.FCHAdminDB.updateAnnouncementStatus(id, nextStatus);
          showToast(`Announcement ${nextStatus === "published" ? "published" : "unpublished"}.`);
        } catch (err) {
          showToast(err && err.message ? err.message : "Status update failed.", "error");
        }
      } else if (act === "delete") {
        if (!global.confirm(`Delete announcement "${ann.title}"? This action cannot be undone.`)) return;
        try {
          await global.FCHAdminDB.deleteAnnouncement(id, ann.title);
          showToast("Announcement deleted.");
        } catch (err) {
          showToast(err && err.message ? err.message : "Delete failed.", "error");
        }
      }
    });
  }

  function startRealtimeSubscription() {
    if (unsubAnnouncements) return;
    const wait = () => {
      if (global.FCHAdminDB && typeof global.FCHAdminDB.subscribeAnnouncements === "function") {
        unsubAnnouncements = global.FCHAdminDB.subscribeAnnouncements((list) => {
          announcementsCache = list || [];
          renderList();
        });
      } else {
        setTimeout(wait, 150);
      }
    };
    wait();
  }

  function initAdminAnnouncements() {
    bindUI();
    startRealtimeSubscription();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAdminAnnouncements);
  } else {
    initAdminAnnouncements();
  }
