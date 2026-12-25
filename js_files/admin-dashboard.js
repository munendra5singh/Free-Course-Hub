/* FreeCourseHub Admin Dashboard Controller */
(function (global) {
  "use strict";

  const LOGIN_PAGE_URL = "admin-login.html";
  let adminAccessVerified = false;
  let currentAdminUser = null;
  let contactMessagesCache = [];
  let adminLogsCache = [];
  let followersCache = [];
  let notifEventsCache = [];
  let eligibleTokensCount = 0;
  let messagesUnsub = null;
  let logsUnsub = null;
  let notifEventsUnsub = null;
  let confirmCallback = null;

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isAdminAuthenticated() {
    return Boolean(
      adminAccessVerified &&
      global.FCHFirebaseAuth &&
      global.FCHFirebaseAuth.getCurrentUser()
    );
  }

  function redirectToLogin() {
    global.location.replace(LOGIN_PAGE_URL);
  }

  // Tolerant search: exact substring OR 1-char edit tolerance on words >= 4 chars
  function fuzzyIncludes(haystack, query) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return true;
    const text = String(haystack || "").toLowerCase();
    if (text.includes(q)) return true;

    const qTokens = q.split(/\s+/).filter(Boolean);
    const words = text.split(/[^a-z0-9]+/).filter(Boolean);

    return qTokens.every((tok) => {
      if (text.includes(tok)) return true;
      if (tok.length < 4) return false;
      return words.some((w) => levenshtein(tok, w) <= (tok.length >= 7 ? 2 : 1));
    });
  }

  function levenshtein(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 3;
    const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 0; i <= a.length; i++) dp[i][0] = i;
    for (let j = 0; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      }
    }
    return dp[a.length][b.length];
  }

  let toastTimer = null;
  function showToast(msg, type = "success") {
    const el = document.getElementById("admToast");
    const textEl = document.getElementById("admToastText");
    const iconEl = document.getElementById("admToastIcon");
    if (!el || !textEl) return;
    el.className = "adm-toast visible " + (type === "error" ? "error" : "success");
    if (iconEl) {
      iconEl.className = type === "error" ? "fas fa-circle-exclamation" : "fas fa-circle-check";
    }
    textEl.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove("visible");
    }, 3400);
  }

  function openConfirmModal({ title, message, confirmLabel = "Confirm", danger = false, onConfirm }) {
    const modal = document.getElementById("admConfirmModal");
    const titleEl = document.getElementById("admConfirmTitle");
    const msgEl = document.getElementById("admConfirmMsg");
    const okBtn = document.getElementById("admConfirmOkBtn");
    if (!modal) return;
    if (titleEl) titleEl.textContent = title || "Confirm Action";
    if (msgEl) msgEl.textContent = message || "Are you sure?";
    if (okBtn) {
      okBtn.textContent = confirmLabel;
      okBtn.className = danger ? "adm-btn adm-btn-danger" : "adm-btn adm-btn-primary";
    }
    confirmCallback = onConfirm;
    modal.classList.add("active");
  }

  function closeConfirmModal() {
    const modal = document.getElementById("admConfirmModal");
    if (modal) modal.classList.remove("active");
    confirmCallback = null;
  }

  function switchTab(tabId) {
    const meta = {
      dashboard: ["Dashboard Overview", "Monitor courses, categories, followers, and real-time platform activity."],
      "add-course": ["Add / Edit Course", "Create a new course or update an existing course across FreeCourseHub."],
      "manage-courses": ["Course Catalog", "Search, filter, reorder, feature, and manage all courses."],
      "manage-categories": ["Category Management", "Organize course categories, icons, visibility, and order."],
      "contact-management": ["Contact & Messages", "Review incoming visitor messages and manage public contact cards."],
      followers: ["Followers Management", "View, search, filter, and export community followers from Firebase."],
      notifications: ["Push Notifications", "Send test alerts, monitor delivery stats, and view notification history."],
      announcements: ["Website Updates & Announcements", "Create, schedule, preview, and publish popups, announcement bars, and banners."],
      feedback: ["Feedback Management", "Review visitor feedback, ratings, bug reports, and mark items as read or unread."],
      settings: ["Website Settings", "Configure branding, homepage hero text, course display, and theme."]
    };
    const sidebarTab = tabId === "add-course" ? "manage-courses" : tabId;
    document.querySelectorAll(".adm-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === sidebarTab);
    });
    document.querySelectorAll(".adm-tab-pane").forEach((pane) => {
      pane.classList.toggle("active", pane.id === "admTab-" + tabId);
    });
    const pageTitle = document.getElementById("admPageTitle");
    const pageSub = document.getElementById("admPageSub");
    const entry = meta[tabId] || ["Admin Dashboard", ""];
    if (pageTitle) pageTitle.textContent = entry[0];
    if (pageSub) pageSub.textContent = entry[1];
  }

  function getAllCoursesSafe(includeHidden = true) {
    if (typeof FreeCourseYouTube !== "undefined" && typeof FreeCourseYouTube.getAllCourses === "function") {
      return FreeCourseYouTube.getAllCourses(includeHidden);
    }
    return typeof allCoursesMasterData !== "undefined" ? allCoursesMasterData : [];
  }

  function getAllCategoriesSafe(includeHidden = true) {
    if (typeof FreeCourseYouTube !== "undefined" && typeof FreeCourseYouTube.getAllCategories === "function") {
      return FreeCourseYouTube.getAllCategories(includeHidden);
    }
    return [];
  }

  function isBaseCourseId(courseId) {
    const base = global.__baseAllCoursesMasterData || [];
    return base.some((c) => (c.id || c.name) === courseId);
  }

  // --- RENDER ANALYTICS ---
  function renderAnalytics() {
    const allCourses = getAllCoursesSafe(true);
    const published = allCourses.filter((c) => c.visible !== false);
    const hidden = allCourses.filter((c) => c.visible === false);
    const categories = getAllCategoriesSafe(true);
    const unreadMsgs = contactMessagesCache.filter((m) => m.status !== "read").length;

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(val);
    };

    setTxt("admStatTotalCourses", allCourses.length);
    setTxt("admStatPublished", published.length);
    setTxt("admStatHidden", hidden.length);
    setTxt("admStatCategories", categories.length);
    setTxt("admStatFollowers", followersCache.length);
    setTxt("admStatMessages", contactMessagesCache.length);

    const folBadge = document.getElementById("admFollowerCountBadge");
    if (folBadge) {
      folBadge.textContent = String(followersCache.length);
      folBadge.style.display = followersCache.length > 0 ? "inline-block" : "none";
    }

    const msgBadge = document.getElementById("admUnreadBadge");
    if (msgBadge) {
      msgBadge.textContent = String(unreadMsgs);
      msgBadge.style.display = unreadMsgs > 0 ? "inline-block" : "none";
    }

    // Recent / Recently Updated Courses
    const recentContainer = document.getElementById("admRecentCoursesList");
    if (recentContainer) {
      const sortedRecent = allCourses
        .slice()
        .sort((a, b) => String(b.updatedAtIso || b.createdAtIso || "").localeCompare(String(a.updatedAtIso || a.createdAtIso || "")))
        .slice(0, 5);

      recentContainer.innerHTML = sortedRecent.length
        ? sortedRecent.map((c) => {
            const cat = Array.isArray(c.category) ? c.category.join(", ") : (c.category || "General");
            const visPill = c.visible === false
              ? '<span class="adm-pill adm-pill-warning">Hidden</span>'
              : '<span class="adm-pill adm-pill-success">Published</span>';
            return `
              <div class="adm-item-row">
                <div class="adm-item-info">
                  <h4>${escapeHtml(c.name)}</h4>
                  <div class="adm-item-meta">${escapeHtml(cat)} ${visPill}</div>
                </div>
                <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-quick-edit="${escapeHtml(c.id || c.name)}"><i class="fas fa-edit"></i> Edit</button>
              </div>
            `;
          }).join("")
        : '<p style="color:var(--adm-text-muted); font-size:13px;">No courses available.</p>';

      recentContainer.querySelectorAll("[data-quick-edit]").forEach((btn) => {
        btn.addEventListener("click", () => startEditCourse(btn.getAttribute("data-quick-edit")));
      });
    }

    // Recent Admin Activities
    const logsContainer = document.getElementById("admActivityList");
    if (logsContainer) {
      logsContainer.innerHTML = adminLogsCache.length
        ? adminLogsCache.slice(0, 6).map((log) => `
            <div class="adm-item-row">
              <div class="adm-item-info">
                <h4>${escapeHtml(log.action)}: ${escapeHtml(log.target)}</h4>
                <div class="adm-item-meta">
                  <span>${escapeHtml(log.details || "Updated")}</span>
                  <span>• ${escapeHtml(log.adminEmail || "admin")}</span>
                </div>
              </div>
            </div>
          `).join("")
        : '<p style="color:var(--adm-text-muted); font-size:13px;">No recent admin activities recorded in Firestore yet.</p>';
    }
  }

  // --- COURSE MANAGEMENT ---
  function populateCourseCategorySelect(selectedVal) {
    const sel = document.getElementById("admCourseCategory");
    const filterSel = document.getElementById("admCourseCatFilter");
    const cats = getAllCategoriesSafe(true);

    if (sel) {
      const prev = selectedVal || sel.value;
      sel.innerHTML = "";
      cats.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.name;
        opt.textContent = c.name;
        sel.appendChild(opt);
      });
      const addOpt = document.createElement("option");
      addOpt.value = "__ADD_NEW__";
      addOpt.textContent = "+ Add New Category";
      sel.appendChild(addOpt);
      if (prev && prev !== "__ADD_NEW__" && cats.some((c) => c.name === prev)) {
        sel.value = prev;
      }
    }

    if (filterSel) {
      const prevF = filterSel.value;
      filterSel.innerHTML = '<option value="ALL">All Categories</option>';
      cats.forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.name;
        opt.textContent = c.name;
        filterSel.appendChild(opt);
      });
      if (prevF && cats.some((c) => c.name === prevF)) {
        filterSel.value = prevF;
      }
    }
  }

  function renderCoursesList() {
    const container = document.getElementById("admCoursesList");
    if (!container) return;

    const q = (document.getElementById("admCourseSearch") || {}).value || "";
    const catFilter = (document.getElementById("admCourseCatFilter") || {}).value || "ALL";
    const visFilter = (document.getElementById("admCourseVisFilter") || {}).value || "ALL";
    const sortBy = (document.getElementById("admCourseSort") || {}).value || "order";

    let list = getAllCoursesSafe(true).filter((c) => {
      const cats = Array.isArray(c.category) ? c.category : [c.category || ""];
      if (catFilter !== "ALL" && !cats.includes(catFilter)) return false;
      if (visFilter === "PUBLISHED" && c.visible === false) return false;
      if (visFilter === "HIDDEN" && c.visible !== false) return false;
      if (visFilter === "FEATURED" && !c.featured) return false;
      if (q.trim()) {
        const hay = `${c.name || ""} ${c.desc || c.description || ""} ${cats.join(" ")}`;
        if (!fuzzyIncludes(hay, q)) return false;
      }
      return true;
    });

    if (sortBy === "az") {
      list.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    } else if (sortBy === "recent") {
      list.sort((a, b) => String(b.updatedAtIso || b.createdAtIso || "").localeCompare(String(a.updatedAtIso || a.createdAtIso || "")));
    }

    container.innerHTML = "";
    if (list.length === 0) {
      container.innerHTML = '<div class="adm-card" style="text-align:center; color:var(--adm-text-muted);">No matching courses found.</div>';
      return;
    }

    list.forEach((course, idx) => {
      const id = course.id || course.name;
      const catLabel = Array.isArray(course.category) ? course.category.join(", ") : (course.category || "General");
      const imgAttrs = typeof FreeCourseYouTube !== "undefined" ? FreeCourseYouTube.getCourseImageAttrs(course) : `src="${escapeHtml(course.img || "")}"`;
      const isHidden = course.visible === false;
      const isFeatured = Boolean(course.featured);

      const row = document.createElement("div");
      row.className = "adm-item-row";
      row.innerHTML = `
        <div class="adm-item-main">
          <img ${imgAttrs} alt="${escapeHtml(course.name)}" class="adm-thumb"/>
          <div class="adm-item-info">
            <h4>${escapeHtml(course.name)}</h4>
            <div class="adm-item-meta">
              <span>${escapeHtml(catLabel)}</span>
              <span>• ${escapeHtml(course.language || "Hindi")}</span>
              ${isHidden ? '<span class="adm-pill adm-pill-warning">Hidden</span>' : '<span class="adm-pill adm-pill-success">Published</span>'}
              ${isFeatured ? '<span class="adm-pill adm-pill-brand"><i class="fas fa-star"></i> Featured</span>' : ""}
            </div>
          </div>
        </div>
        <div class="adm-action-group">
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-move-course="up" data-cid="${escapeHtml(id)}" title="Move Up" aria-label="Move Up" ${idx === 0 || sortBy !== "order" ? "disabled" : ""}><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-move-course="down" data-cid="${escapeHtml(id)}" title="Move Down" aria-label="Move Down" ${idx === list.length - 1 || sortBy !== "order" ? "disabled" : ""}><i class="fas fa-arrow-down"></i></button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-toggle-vis="${escapeHtml(id)}">${isHidden ? '<i class="fas fa-eye"></i> Publish' : '<i class="fas fa-eye-slash"></i> Hide'}</button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-toggle-feat="${escapeHtml(id)}">${isFeatured ? '<i class="fas fa-star"></i> Unfeature' : '<i class="far fa-star"></i> Feature'}</button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-dup-course="${escapeHtml(id)}" title="Duplicate" aria-label="Duplicate"><i class="fas fa-copy"></i></button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-edit-course="${escapeHtml(id)}"><i class="fas fa-edit"></i> Edit</button>
          <button type="button" class="adm-btn adm-btn-danger adm-btn-sm adm-btn-icon" data-del-course="${escapeHtml(id)}" title="Delete" aria-label="Delete"><i class="fas fa-trash"></i></button>
        </div>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll("[data-edit-course]").forEach((btn) => {
      btn.addEventListener("click", () => startEditCourse(btn.getAttribute("data-edit-course")));
    });

    container.querySelectorAll("[data-dup-course]").forEach((btn) => {
      btn.addEventListener("click", () => duplicateCourse(btn.getAttribute("data-dup-course")));
    });

    container.querySelectorAll("[data-toggle-vis]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!isAdminAuthenticated()) return;
        const cid = btn.getAttribute("data-toggle-vis");
        const course = getAllCoursesSafe(true).find((c) => (c.id || c.name) === cid);
        if (!course) return;
        const nextVis = course.visible === false;
        const shouldNotify = nextVis && !course.notifiedOnce;
        try {
          btn.disabled = true;
          await global.FCHAdminDB.saveCourse(Object.assign({}, course, {
            id: cid,
            visible: nextVis,
            notifiedOnce: Boolean(course.notifiedOnce || nextVis)
          }), false);
          showToast(nextVis ? "Course is now published on the website." : "Course hidden from public website.");
          if (shouldNotify) {
            dispatchCourseNotification(Object.assign({}, course, { id: cid }));
          }
        } catch (err) {
          showToast(err.message || "Failed to update visibility.", "error");
        } finally {
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll("[data-toggle-feat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!isAdminAuthenticated()) return;
        const cid = btn.getAttribute("data-toggle-feat");
        const course = getAllCoursesSafe(true).find((c) => (c.id || c.name) === cid);
        if (!course) return;
        const nextFeat = !course.featured;
        try {
          btn.disabled = true;
          await global.FCHAdminDB.saveCourse(Object.assign({}, course, { id: cid, featured: nextFeat }), false);
          showToast(nextFeat ? "Course marked as Featured." : "Course removed from Featured.");
        } catch (err) {
          showToast(err.message || "Failed to update featured status.", "error");
        } finally {
          btn.disabled = false;
        }
      });
    });

    container.querySelectorAll("[data-move-course]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!isAdminAuthenticated()) return;
        const dir = btn.getAttribute("data-move-course");
        const cid = btn.getAttribute("data-cid");
        const full = getAllCoursesSafe(true).slice();
        const pos = full.findIndex((c) => (c.id || c.name) === cid);
        const swapPos = dir === "up" ? pos - 1 : pos + 1;
        if (pos < 0 || swapPos < 0 || swapPos >= full.length) return;
        const tmp = full[pos];
        full[pos] = full[swapPos];
        full[swapPos] = tmp;
        try {
          await global.FCHAdminDB.reorderCourses(
            full.map((c) => ({ id: c.id || c.name, baseFields: c }))
          );
          showToast("Course order updated on website.");
        } catch (err) {
          showToast(err.message || "Failed to reorder courses.", "error");
        }
      });
    });

    container.querySelectorAll("[data-del-course]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!isAdminAuthenticated()) return;
        const cid = btn.getAttribute("data-del-course");
        const course = getAllCoursesSafe(true).find((c) => (c.id || c.name) === cid);
        if (!course) return;
        openConfirmModal({
          title: "Delete Course",
          message: `Are you sure you want to delete "${course.name}"? It will be removed from the public website immediately.`,
          confirmLabel: "Delete Course",
          danger: true,
          onConfirm: async () => {
            try {
              await global.FCHAdminDB.deleteCourse(cid, isBaseCourseId(cid), course.name);
              if (course.customThumbnail) {
                await global.FCHAdminDB.deleteStorageImageByUrl(course.customThumbnail);
              }
              showToast("Course deleted from database.");
            } catch (err) {
              showToast(err.message || "Failed to delete course.", "error");
            }
          }
        });
      });
    });
  }

  async function duplicateCourse(cid) {
    if (!isAdminAuthenticated()) return;
    const course = getAllCoursesSafe(true).find((c) => (c.id || c.name) === cid);
    if (!course) return;
    const copy = Object.assign({}, course, {
      id: "course-" + Date.now(),
      name: course.name + " (Copy)",
      visible: false,
      featured: false
    });
    try {
      await global.FCHAdminDB.saveCourse(copy, true);
      showToast("Course duplicated (saved as Hidden).");
    } catch (err) {
      showToast(err.message || "Failed to duplicate course.", "error");
    }
  }

  function startEditCourse(courseId) {
    const course = getAllCoursesSafe(true).find((c) => (c.id || c.name) === courseId);
    if (!course) return;
    switchTab("add-course");
    document.getElementById("admCourseFormHeading").textContent = "Edit Course";
    document.getElementById("admCourseSubmitBtn").textContent = "Save Changes";
    document.getElementById("admEditCourseId").value = courseId;
    document.getElementById("admCourseName").value = course.name || "";
    const catVal = Array.isArray(course.category) ? course.category[0] : (course.category || "");
    populateCourseCategorySelect(catVal);
    document.getElementById("admCourseLang").value = course.language === "English" ? "English" : "Hindi";
    document.getElementById("admCourseDesc").value = course.desc || course.description || "";
    document.getElementById("admCourseUrl").value = course.link || "";
    document.getElementById("admCourseOrder").value = typeof course.order === "number" ? course.order : 0;
    document.getElementById("admCourseVisible").checked = course.visible !== false;
    document.getElementById("admCourseFeatured").checked = Boolean(course.featured);

    const isCustom = course.thumbnailMode === "custom" || Boolean(course.customThumbnail);
    document.getElementById("admThumbCustom").checked = isCustom;
    document.getElementById("admThumbAuto").checked = !isCustom;
    document.getElementById("admCustomThumbUrl").value = isCustom ? (course.customThumbnail || course.img || "") : "";
    updateCoursePreview();
  }

  function resetCourseForm() {
    document.getElementById("admCourseFormHeading").textContent = "Add New Course";
    document.getElementById("admCourseSubmitBtn").textContent = "Create Course";
    document.getElementById("admEditCourseId").value = "";
    document.getElementById("admCourseForm").reset();
    document.getElementById("admCourseFormError").style.display = "none";
    document.getElementById("admInlineNewCatBox").style.display = "none";
    document.getElementById("admCourseVisible").checked = true;
    document.getElementById("admCourseFeatured").checked = false;
    document.getElementById("admThumbAuto").checked = true;
    populateCourseCategorySelect();
    updateCoursePreview();
  }

  function updateCoursePreview() {
    if (typeof FreeCourseYouTube === "undefined") return;
    const urlVal = (document.getElementById("admCourseUrl").value || "").trim();
    const parsed = FreeCourseYouTube.parseYouTubeUrl(urlVal);
    const badge = document.getElementById("admUrlDetectBadge");
    if (badge) {
      if (parsed.playlistId) {
        badge.textContent = "Valid YouTube Playlist ID: " + parsed.playlistId + (parsed.videoId ? " (Video: " + parsed.videoId + ")" : "");
        badge.className = "adm-pill adm-pill-success";
      } else if (parsed.videoId) {
        badge.textContent = "Valid YouTube Video ID: " + parsed.videoId;
        badge.className = "adm-pill adm-pill-success";
      } else if (urlVal) {
        badge.textContent = "External or non-YouTube URL";
        badge.className = "adm-pill adm-pill-warning";
      } else {
        badge.textContent = "Enter a YouTube playlist/video URL or course link";
        badge.className = "adm-pill adm-pill-muted";
      }
    }

    const isCustom = document.getElementById("admThumbCustom").checked;
    document.getElementById("admCustomThumbFields").style.display = isCustom ? "block" : "none";

    const previewImg = document.getElementById("admThumbPreviewImg");
    if (previewImg) {
      const customUrl = (document.getElementById("admCustomThumbUrl").value || "").trim();
      const previewCourse = {
        link: urlVal,
        thumbnailMode: isCustom ? "custom" : "auto",
        customThumbnail: isCustom ? customUrl : "",
        youtubeVideoId: parsed.videoId || ""
      };
      previewImg.removeAttribute("data-fb-step");
      previewImg.setAttribute("data-yt-vid", parsed.videoId || "");
      previewImg.onerror = () => FreeCourseYouTube.handleThumbnailError(previewImg);
      previewImg.src = FreeCourseYouTube.resolveCourseThumbnail(previewCourse);
    }
  }

  // --- CATEGORY MANAGEMENT ---
  function renderCategoriesList() {
    const container = document.getElementById("admCategoriesList");
    if (!container) return;
    const q = (document.getElementById("admCatSearch") || {}).value || "";
    const allCats = getAllCategoriesSafe(true);
    const filtered = q.trim()
      ? allCats.filter((c) => fuzzyIncludes(c.name, q))
      : allCats;

    container.innerHTML = "";
    if (filtered.length === 0) {
      container.innerHTML = '<p style="color:var(--adm-text-muted); font-size:13.5px;">No categories match your search.</p>';
      return;
    }

    filtered.forEach((cat, idx) => {
      const isDefaultOther = cat.isDefault || cat.id === "other" || String(cat.name || "").trim().toLowerCase() === "other";
      const row = document.createElement("div");
      row.className = "adm-item-row";
      row.innerHTML = `
        <div class="adm-item-main">
          ${cat.image
            ? `<img src="${escapeHtml(cat.image)}" alt="${escapeHtml(cat.name)}" class="adm-thumb" style="width:46px; height:46px; border-radius:10px;"/>`
            : `<div class="adm-kpi-icon" style="width:42px; height:42px;"><i class="${escapeHtml(cat.icon || "fas fa-folder")}"></i></div>`}
          <div class="adm-item-info">
            <h4>${escapeHtml(cat.name)}</h4>
            <div class="adm-item-meta">
              <span>${cat.count} ${cat.count === 1 ? "course" : "courses"}</span>
              ${isDefaultOther ? '<span class="adm-pill adm-pill-brand">Default</span>' : ""}
              ${cat.visible === false ? '<span class="adm-pill adm-pill-warning">Hidden</span>' : '<span class="adm-pill adm-pill-success">Visible</span>'}
            </div>
          </div>
        </div>
        <div class="adm-action-group">
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-move-cat="up" data-cname="${escapeHtml(cat.name)}" title="Move Up" aria-label="Move Up" ${idx === 0 || q.trim() ? "disabled" : ""}><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-move-cat="down" data-cname="${escapeHtml(cat.name)}" title="Move Down" aria-label="Move Down" ${idx === filtered.length - 1 || q.trim() ? "disabled" : ""}><i class="fas fa-arrow-down"></i></button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-edit-cat="${escapeHtml(cat.name)}"><i class="fas fa-edit"></i> Edit</button>
          ${isDefaultOther ? "" : `<button type="button" class="adm-btn adm-btn-danger adm-btn-sm adm-btn-icon" data-del-cat="${escapeHtml(cat.name)}" title="Delete" aria-label="Delete"><i class="fas fa-trash"></i></button>`}
        </div>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll("[data-move-cat]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!isAdminAuthenticated()) return;
        const dir = btn.getAttribute("data-move-cat");
        const cname = btn.getAttribute("data-cname");
        const full = getAllCategoriesSafe(true).slice();
        const pos = full.findIndex((c) => c.name === cname);
        const swap = dir === "up" ? pos - 1 : pos + 1;
        if (pos < 0 || swap < 0 || swap >= full.length) return;
        const tmp = full[pos];
        full[pos] = full[swap];
        full[swap] = tmp;
        try {
          await global.FCHAdminDB.reorderCategories(full);
          showToast("Category order updated.");
        } catch (err) {
          showToast(err.message || "Failed to reorder categories.", "error");
        }
      });
    });

    container.querySelectorAll("[data-edit-cat]").forEach((btn) => {
      btn.addEventListener("click", () => openEditCategoryModal(btn.getAttribute("data-edit-cat")));
    });

    container.querySelectorAll("[data-del-cat]").forEach((btn) => {
      btn.addEventListener("click", () => openDeleteCategoryModal(btn.getAttribute("data-del-cat")));
    });
  }

  function openEditCategoryModal(catName) {
    const cat = getAllCategoriesSafe(true).find((c) => c.name === catName);
    if (!cat) return;
    document.getElementById("admEditCatOldName").value = cat.name;
    document.getElementById("admEditCatId").value = cat.id || "";
    document.getElementById("admEditCatName").value = cat.name;
    document.getElementById("admEditCatIcon").value = cat.icon || "fas fa-folder";
    document.getElementById("admEditCatImage").value = cat.image || "";
    document.getElementById("admEditCatVisible").checked = cat.visible !== false;
    document.getElementById("admCatEditModal").classList.add("active");
  }

  function openDeleteCategoryModal(catName) {
    if (String(catName || "").trim().toLowerCase() === "other") {
      showToast('The default "Other" category cannot be deleted.', "error");
      return;
    }
    const allCats = getAllCategoriesSafe(true);
    const cat = allCats.find((c) => c.name === catName);
    if (!cat) return;
    const affected = getAllCoursesSafe(true).filter((c) => {
      const arr = Array.isArray(c.category) ? c.category : [c.category];
      return arr.includes(catName);
    });

    const modal = document.getElementById("admCatDeleteModal");
    const infoEl = document.getElementById("admDelCatInfo");
    const reassignWrap = document.getElementById("admDelCatReassignWrap");
    const reassignSel = document.getElementById("admDelCatReassignSelect");

    document.getElementById("admDelCatId").value = cat.id || "";
    document.getElementById("admDelCatName").value = cat.name;

    if (affected.length > 0) {
      infoEl.textContent = `"${catName}" contains ${affected.length} course(s). Select a category to safely reassign those courses before deleting:`;
      reassignWrap.style.display = "block";
      reassignSel.innerHTML = "";
      allCats.filter((c) => c.name !== catName).forEach((c) => {
        const opt = document.createElement("option");
        opt.value = c.name;
        opt.textContent = c.name;
        reassignSel.appendChild(opt);
      });
    } else {
      infoEl.textContent = `Are you sure you want to delete the empty category "${catName}"?`;
      reassignWrap.style.display = "none";
      reassignSel.innerHTML = "";
    }

    modal.classList.add("active");
  }

  // --- CONTACT MESSAGES & CARDS ---
  function renderContactMessages() {
    const container = document.getElementById("admMessagesList");
    if (!container) return;
    const q = (document.getElementById("admMsgSearch") || {}).value || "";
    const filter = (document.getElementById("admMsgFilter") || {}).value || "ALL";

    const filtered = contactMessagesCache.filter((m) => {
      if (filter === "UNREAD" && m.status === "read") return false;
      if (filter === "READ" && m.status !== "read") return false;
      if (q.trim()) {
        const hay = `${m.name || ""} ${m.email || ""} ${m.subject || ""} ${m.message || ""}`;
        if (!fuzzyIncludes(hay, q)) return false;
      }
      return true;
    });

    container.innerHTML = "";
    if (filtered.length === 0) {
      container.innerHTML = '<p style="color:var(--adm-text-muted); font-size:13.5px; padding:10px 0;">No contact messages found.</p>';
      return;
    }

    filtered.forEach((m) => {
      const isRead = m.status === "read";
      const dateStr = m.createdAtIso ? new Date(m.createdAtIso).toLocaleString() : "";
      const row = document.createElement("div");
      row.className = "adm-item-row";
      row.innerHTML = `
        <div class="adm-item-info" style="min-width:0;">
          <h4 style="white-space:normal;">${escapeHtml(m.subject || "General Inquiry")} ${isRead ? '<span class="adm-pill adm-pill-muted">Read</span>' : '<span class="adm-pill adm-pill-brand">Unread</span>'}</h4>
          <div class="adm-item-meta" style="margin-bottom:6px;">
            <span><strong>${escapeHtml(m.name)}</strong> (${escapeHtml(m.email)})</span>
            ${dateStr ? `<span>• ${escapeHtml(dateStr)}</span>` : ""}
          </div>
          <p style="margin:0; font-size:13.5px; color:var(--adm-text-sec); white-space:pre-wrap;">${escapeHtml(m.message)}</p>
        </div>
        <div class="adm-action-group">
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm" data-msg-toggle="${escapeHtml(m.id)}" data-next-status="${isRead ? "unread" : "read"}">
            ${isRead ? '<i class="fas fa-envelope"></i> Mark Unread' : '<i class="fas fa-envelope-open"></i> Mark Read'}
          </button>
          <button type="button" class="adm-btn adm-btn-danger adm-btn-sm adm-btn-icon" data-msg-del="${escapeHtml(m.id)}" title="Delete" aria-label="Delete"><i class="fas fa-trash"></i></button>
        </div>
      `;
      container.appendChild(row);
    });

    container.querySelectorAll("[data-msg-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!isAdminAuthenticated()) return;
        const id = btn.getAttribute("data-msg-toggle");
        const next = btn.getAttribute("data-next-status");
        try {
          await global.FCHAdminDB.markMessageStatus(id, next);
          showToast("Message marked as " + next + ".");
        } catch (err) {
          showToast(err.message || "Failed to update message.", "error");
        }
      });
    });

    container.querySelectorAll("[data-msg-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (!isAdminAuthenticated()) return;
        const id = btn.getAttribute("data-msg-del");
        openConfirmModal({
          title: "Delete Message",
          message: "Permanently delete this contact message?",
          confirmLabel: "Delete",
          danger: true,
          onConfirm: async () => {
            try {
              await global.FCHAdminDB.deleteContactMessage(id);
              showToast("Contact message deleted.");
            } catch (err) {
              showToast(err.message || "Failed to delete message.", "error");
            }
          }
        });
      });
    });
  }

  function renderContactCardsEditor() {
    const container = document.getElementById("admContactFieldsList");
    if (!container || typeof FreeCourseYouTube === "undefined") return;
    const cards = FreeCourseYouTube.getContactCards();
    container.innerHTML = cards.map((card, idx) => `
      <div class="adm-contact-edit-box">
        <div class="adm-card-head" style="margin-bottom:12px; padding-bottom:10px;">
          <strong style="display:flex; align-items:center; gap:8px; font-size:14.5px;">
            <i class="${escapeHtml(card.icon)}" style="color:${escapeHtml(card.color)};"></i> ${escapeHtml(card.title)}
          </strong>
          <label class="adm-switch" title="Show on Contact Page">
            <input type="checkbox" data-con-visible="${idx}" ${card.visible !== false ? "checked" : ""}/>
            <span class="adm-slider"></span>
          </label>
        </div>
        <div class="adm-field">
          <label>${card.id === "email" ? "Email / mailto URL" : "Platform URL"}</label>
          <input type="text" class="adm-input" data-con-url="${idx}" value="${escapeHtml(card.url)}"/>
        </div>
        <div class="adm-field" style="margin-bottom:0;">
          <label>Short Description</label>
          <input type="text" class="adm-input" data-con-desc="${idx}" value="${escapeHtml(card.desc)}"/>
        </div>
      </div>
    `).join("");
  }

  // --- FOLLOWERS MANAGEMENT ---
  async function loadFollowersData(showFeedback = false) {
    if (!isAdminAuthenticated() || typeof global.getFollowersFirebase !== "function") return;
    const tbody = document.querySelector("#listDisplay tbody");
    if (tbody) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--adm-text-muted); padding:20px;"><i class="fas fa-spinner fa-spin"></i> Loading followers from Firebase...</td></tr>';
    }
    try {
      if (typeof global.migrateLegacyFollowersToSeparated === "function") {
        await global.migrateLegacyFollowersToSeparated().catch(() => {});
      }
      const list = await global.getFollowersFirebase();
      followersCache = Array.isArray(list) ? list : [];
      renderAnalytics();
      renderFollowersTable();
      if (showFeedback) showToast("Followers list refreshed.");
    } catch (err) {
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--adm-danger); padding:20px;">Unable to load followers from Firebase.</td></tr>';
      }
      if (showFeedback) showToast("Failed to refresh followers.", "error");
    }
  }

  function renderFollowersTable() {
    const tbody = document.querySelector("#listDisplay tbody");
    if (!tbody) return;

    const total = followersCache.length;
    const maleCount = followersCache.filter((u) => String(u.gender || "").toLowerCase() === "male").length;
    const femaleCount = followersCache.filter((u) => String(u.gender || "").toLowerCase() === "female").length;

    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v);
    };
    setTxt("admFolTotal", total);
    setTxt("admFolMale", maleCount);
    setTxt("admFolFemale", femaleCount);

    const q = (document.getElementById("admFolSearch") || {}).value || "";
    const gFilter = (document.getElementById("admFolGenderFilter") || {}).value || "ALL";
    const sortBy = (document.getElementById("admFolSort") || {}).value || "newest";

    let indexed = followersCache.map((u, idx) => Object.assign({}, u, { _origIndex: idx }));
    if (gFilter !== "ALL") {
      indexed = indexed.filter((u) => String(u.gender || "").toLowerCase() === gFilter);
    }
    if (q.trim()) {
      indexed = indexed.filter((u) => fuzzyIncludes(`${u.name || ""} ${u.phone || ""} ${u.email || ""}`, q));
    }
    if (sortBy === "newest") {
      indexed.reverse();
    } else if (sortBy === "az") {
      indexed.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    }

    if (indexed.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:var(--adm-text-muted); padding:22px;">No matching followers found.</td></tr>';
      return;
    }

    tbody.innerHTML = indexed.map((u) => {
      const initial = String(u.name || "F").trim().charAt(0).toUpperCase() || "F";
      const genderLower = String(u.gender || "").toLowerCase();
      const genderPill = genderLower === "female"
        ? '<span class="adm-pill adm-pill-brand">Female</span>'
        : '<span class="adm-pill adm-pill-info">Male</span>';
      const profileCol = u.email ? escapeHtml(u.email) : '<span style="color:var(--adm-text-muted);">Community Member</span>';
      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:10px;">
              <span class="adm-avatar-pill">${escapeHtml(initial)}</span>
              <strong>${escapeHtml(u.name || "Unnamed")}</strong>
            </div>
          </td>
          <td>${escapeHtml(u.phone || "—")}</td>
          <td>${profileCol}</td>
          <td>${genderPill}</td>
          <td>
            <button type="button" class="adm-btn adm-btn-danger adm-btn-sm" data-remove-fol="${u._origIndex}">
              <i class="fas fa-trash"></i> Remove
            </button>
          </td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-remove-fol]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-remove-fol"));
        const target = followersCache[idx];
        openConfirmModal({
          title: "Remove Follower",
          message: `Remove "${target ? target.name : "this follower"}" from the Community Followers list?`,
          confirmLabel: "Remove",
          danger: true,
          onConfirm: async () => {
            await global.removeFollower(idx);
            await loadFollowersData(false);
            showToast("Follower removed.");
          }
        });
      });
    });
  }

  let studioDraft = null;
  let studioDirty = false;

  function getPublishedSettings() {
    if (typeof FreeCourseYouTube !== "undefined" && typeof FreeCourseYouTube.getSiteSettings === "function") {
      return JSON.parse(JSON.stringify(FreeCourseYouTube.getSiteSettings()));
    }
    return {};
  }

  function getSavedDraftSettings() {
    if (global.FCHAdminDB && typeof global.FCHAdminDB.getRemoteSnapshotState === "function") {
      const st = global.FCHAdminDB.getRemoteSnapshotState();
      if (st && st.siteSettingsDraft && typeof st.siteSettingsDraft === "object") {
        return JSON.parse(JSON.stringify(Object.assign({}, getPublishedSettings(), st.siteSettingsDraft)));
      }
    }
    return null;
  }

  function setStudioBadge(state) {
    // state: "published" | "draft-saved" | "unsaved"
    studioDirty = state === "unsaved";
    const badge = document.getElementById("admStudioDraftBadge");
    if (!badge) return;
    if (state === "unsaved") {
      badge.textContent = "Unsaved Changes";
      badge.className = "adm-pill adm-pill-warning";
    } else if (state === "draft-saved") {
      badge.textContent = "Draft Saved";
      badge.className = "adm-pill adm-pill-info";
    } else {
      badge.textContent = "Published";
      badge.className = "adm-pill adm-pill-success";
    }
  }

  const CANONICAL_NAV_DEFAULTS = [
    { id: "home", label: "Home", href: "index.html", visible: true },
    { id: "courses", label: "Courses", href: "sections/Courses.html", visible: true },
    { id: "favorites", label: "My Learning", href: "sections/favorites.html", visible: true },
    { id: "blog", label: "Blog", href: "sections/blog.html", visible: true },
    { id: "about", label: "About", href: "sections/about.html", visible: true },
    { id: "contact", label: "Contact", href: "sections/contact.html", visible: true }
  ];
  const CANONICAL_NAV_ICONS = {
    home: "fas fa-home",
    courses: "fas fa-book-open",
    favorites: "fas fa-heart",
    blog: "fas fa-newspaper",
    about: "fas fa-info-circle",
    contact: "fas fa-envelope"
  };

  function normalizeAdminNavItems(items) {
    const list = Array.isArray(items) && items.length > 0 ? items : CANONICAL_NAV_DEFAULTS;
    const seen = new Set();
    const out = [];
    list.forEach((item) => {
      if (!item || !item.id || seen.has(item.id)) return;
      seen.add(item.id);
      const def = CANONICAL_NAV_DEFAULTS.find((d) => d.id === item.id);
      out.push({
        id: item.id,
        label: item.label || (def ? def.label : item.id),
        href: item.href || (def ? def.href : "index.html"),
        visible: item.visible !== false
      });
    });
    CANONICAL_NAV_DEFAULTS.forEach((def) => {
      if (!seen.has(def.id)) {
        seen.add(def.id);
        out.push(Object.assign({}, def));
      }
    });
    return out;
  }

  function renderStudioNavList() {
    const container = document.getElementById("admStudioNavList");
    if (!container || !studioDraft) return;
    studioDraft.navItems = normalizeAdminNavItems(studioDraft.navItems);
    container.innerHTML = studioDraft.navItems.map((item, idx) => `
      <div class="adm-item-row" style="padding:10px 12px;">
        <div class="adm-item-info" style="display:flex; align-items:center; gap:10px;">
          <span style="width:28px; height:28px; border-radius:8px; background:rgba(37,99,235,0.1); color:#2563eb; display:inline-flex; align-items:center; justify-content:center; flex-shrink:0;" title="${escapeHtml(item.id)}"><i class="${CANONICAL_NAV_ICONS[item.id] || "fas fa-link"}"></i></span>
          <input type="text" class="adm-input" data-nav-label="${idx}" value="${escapeHtml(item.label)}" style="min-height:34px; height:34px; font-size:13px;" />
        </div>
        <div class="adm-action-group">
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-nav-move="up" data-nav-idx="${idx}" title="Move Up" aria-label="Move Up" ${idx === 0 ? "disabled" : ""}><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="adm-btn adm-btn-secondary adm-btn-sm adm-btn-icon" data-nav-move="down" data-nav-idx="${idx}" title="Move Down" aria-label="Move Down" ${idx === studioDraft.navItems.length - 1 ? "disabled" : ""}><i class="fas fa-arrow-down"></i></button>
          <label class="adm-switch" title="Show in Menu">
            <input type="checkbox" data-nav-vis="${idx}" ${item.visible !== false ? "checked" : ""}/>
            <span class="adm-slider"></span>
          </label>
        </div>
      </div>
    `).join("");

    container.querySelectorAll("[data-nav-label]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const idx = Number(inp.getAttribute("data-nav-label"));
        studioDraft.navItems[idx].label = inp.value;
        setStudioBadge("unsaved");
      });
    });
    container.querySelectorAll("[data-nav-move]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-nav-idx"));
        const dir = btn.getAttribute("data-nav-move");
        const swap = dir === "up" ? idx - 1 : idx + 1;
        if (swap < 0 || swap >= studioDraft.navItems.length) return;
        const arr = studioDraft.navItems;
        [arr[idx], arr[swap]] = [arr[swap], arr[idx]];
        setStudioBadge("unsaved");
        renderStudioNavList();
      });
    });
    container.querySelectorAll("[data-nav-vis]").forEach((cb) => {
      cb.addEventListener("change", () => {
        const idx = Number(cb.getAttribute("data-nav-vis"));
        studioDraft.navItems[idx].visible = cb.checked;
        setStudioBadge("unsaved");
      });
    });
  }

  function syncSettingsPreviews() {
    const s = studioDraft || {};
    const logoImg = document.getElementById("admSetLogoPreview");
    if (logoImg) {
      if (s.logoUrl) { logoImg.src = s.logoUrl; logoImg.style.display = "inline-block"; }
      else { logoImg.style.display = "none"; logoImg.removeAttribute("src"); }
    }
    const heroImg = document.getElementById("admSetHeroPreview");
    if (heroImg) {
      if (s.heroImage) { heroImg.src = s.heroImage; heroImg.style.display = "inline-block"; }
      else { heroImg.style.display = "none"; heroImg.removeAttribute("src"); }
    }
  }

  function renderSettingsForm(forcePublished = false) {
    if (!studioDraft || forcePublished) {
      const savedDraft = forcePublished ? null : getSavedDraftSettings();
      if (savedDraft) {
        studioDraft = savedDraft;
        setStudioBadge("draft-saved");
      } else {
        studioDraft = getPublishedSettings();
        setStudioBadge("published");
      }
    }
    const s = studioDraft;
    document.querySelectorAll("[data-studio-key]").forEach((el) => {
      const key = el.getAttribute("data-studio-key");
      if (key && s[key] !== undefined) el.value = String(s[key]);
    });
    document.querySelectorAll("[data-studio-bool]").forEach((cb) => {
      const key = cb.getAttribute("data-studio-bool");
      if (key) cb.checked = s[key] !== false;
    });

    const p = document.getElementById("admSetPrimaryColorPicker");
    if (p && /^#[0-9a-f]{6}$/i.test(s.primaryColor || "")) p.value = s.primaryColor;

    syncSettingsPreviews();
    renderStudioNavList();
  }

  // --- PUSH NOTIFICATION MANAGEMENT & DISPATCH ---
  function getWorkerConfigFromUI() {
    const base = global.FCH_PUSH_CONFIG || {};
    const urlInp = document.getElementById("admNotifWorkerUrl");
    const secInp = document.getElementById("admNotifAdminSecret");
    let workerUrl = (urlInp && urlInp.value.trim()) || "";
    let secret = (secInp && secInp.value.trim()) || "";
    try {
      if (!workerUrl) workerUrl = sessionStorage.getItem("fch_worker_url") || base.workerUrl || "";
      if (!secret) secret = sessionStorage.getItem("fch_worker_admin_secret") || "";
    } catch (e) {}
    return { workerUrl, secret };
  }

  async function dispatchCourseNotification(course) {
    // 1. Always create the in-app Notification Box entry in Firestore (with duplicate check)
    if (global.FCHAdminDB && typeof global.FCHAdminDB.createCourseInAppNotification === "function") {
      try {
        await global.FCHAdminDB.createCourseInAppNotification(course);
      } catch (e) {
        console.warn("In-app course notification error:", e);
      }
    }

    const { workerUrl, secret } = getWorkerConfigFromUI();
    let idToken = "";
    try {
      if (currentAdminUser && typeof currentAdminUser.getIdToken === "function") {
        idToken = await currentAdminUser.getIdToken();
      }
    } catch (e) {}

    if (!workerUrl || workerUrl.includes("YOUR_SUBDOMAIN") || (!secret && !idToken)) {
      showToast("Course published & added to website Notification Box!");
      return;
    }

    const eventId = "evt-" + (course.id || Date.now());
    const thumb = typeof FreeCourseYouTube !== "undefined"
      ? FreeCourseYouTube.resolveCourseThumbnail(course)
      : (course.img || "./preview.png");
    const targetUrl = "./sections/course-player.html?id=" + encodeURIComponent(course.id || course.name);

    let cursor = null;
    let totalSent = 0;
    let totalFailed = 0;
    let totalInvalid = 0;

    try {
      let hasMore = true;
      let guard = 0;
      while (hasMore && guard < 25) {
        guard += 1;
        const headers = { "Content-Type": "application/json" };
        if (secret) headers["X-Admin-Secret"] = secret;
        if (idToken) headers["Authorization"] = "Bearer " + idToken;
        const res = await fetch(workerUrl, {
          method: "POST",
          headers,
          body: JSON.stringify({
            eventId,
            courseId: course.id || course.name,
            title: "New Course Available! 🎓",
            body: `${course.name} is now live on FreeCourseHub. Start learning now!`,
            thumbnail: thumb,
            targetUrl,
            cursor,
            batchSize: 20,
            prevSent: totalSent,
            prevFailed: totalFailed,
            prevInvalid: totalInvalid
          })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Push worker request failed (" + res.status + ")");
        }
        if (data.duplicate) {
          showToast("Notification was already sent for this course.");
          return;
        }
        totalSent += Number(data.sent || 0);
        totalFailed += Number(data.failed || 0);
        totalInvalid += Number(data.invalidTokens || 0);
        hasMore = Boolean(data.hasMore);
        cursor = data.nextCursor || null;
      }
      showToast(`Push accepted by FCM! Sent: ${totalSent}, Failed: ${totalFailed}`);
    } catch (err) {
      showToast("In-app notification saved; push worker note: " + (err && err.message ? err.message : "Worker unavailable"), "error");
    }
  }

  async function renderNotificationManagement() {
    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = String(v);
    };

    let pushIndexErr = null;
    if (global.FCHAdminDB && typeof global.FCHAdminDB.countEligiblePushTokens === "function") {
      try {
        const res = await global.FCHAdminDB.countEligiblePushTokens();
        if (typeof res === "number") {
          eligibleTokensCount = res;
        } else if (res && typeof res.count === "number") {
          eligibleTokensCount = res.count;
          pushIndexErr = res.indexError || null;
        }
      } catch (e) {
        pushIndexErr = e && e.message ? e.message : "Failed to count eligible devices.";
      }
    }
    const statusEl = document.getElementById("admNotifStatusText");
    if (pushIndexErr && statusEl && !statusEl.textContent) {
      statusEl.textContent = "Firestore Collection Group index required on pushTokens (active) to count all devices. See Console for link.";
      statusEl.style.color = "var(--adm-warning, #d97706)";
      statusEl.style.display = "block";
    }

    let totalSent = 0;
    let totalFailed = 0;
    let totalInvalid = 0;
    notifEventsCache.forEach((ev) => {
      totalSent += Number(ev.sentCount || 0);
      totalFailed += Number(ev.failedCount || 0);
      totalInvalid += Number(ev.invalidTokensCount || 0);
    });

    const lastEv = notifEventsCache[0];
    const lastDate = lastEv && lastEv.updatedAtIso ? new Date(lastEv.updatedAtIso).toLocaleDateString() : "Never";

    setTxt("admNotifTotalSent", notifEventsCache.length);
    setTxt("admNotifEligible", eligibleTokensCount);
    setTxt("admNotifSuccess", totalSent);
    setTxt("admNotifFailed", totalFailed);
    setTxt("admNotifInvalid", totalInvalid);
    setTxt("admNotifLastDate", lastDate);

    const urlInp = document.getElementById("admNotifWorkerUrl");
    if (urlInp && !urlInp.value) {
      const cfg = getWorkerConfigFromUI();
      if (cfg.workerUrl && !cfg.workerUrl.includes("YOUR_SUBDOMAIN")) urlInp.value = cfg.workerUrl;
    }

    const histEl = document.getElementById("admNotifHistoryList");
    if (histEl) {
      histEl.innerHTML = notifEventsCache.length
        ? notifEventsCache.map((ev) => `
            <div class="adm-item-row">
              <div class="adm-item-info">
                <h4>${escapeHtml(ev.title || "Course Notification")} (${escapeHtml(ev.courseId || "")})</h4>
                <div class="adm-item-meta">
                  <span class="adm-pill adm-pill-success">Sent: ${Number(ev.sentCount || 0)}</span>
                  <span class="adm-pill adm-pill-warning">Failed: ${Number(ev.failedCount || 0)}</span>
                  <span class="adm-pill adm-pill-muted">Invalid: ${Number(ev.invalidTokensCount || 0)}</span>
                  <span>• ${ev.updatedAtIso ? escapeHtml(new Date(ev.updatedAtIso).toLocaleString()) : ""}</span>
                </div>
              </div>
            </div>
          `).join("")
        : '<p style="color:var(--adm-text-muted); font-size:13.5px;">No push notifications dispatched yet.</p>';
    }
  }

  function refreshAllUI() {
    if (!isAdminAuthenticated()) return;
    renderAnalytics();
    populateCourseCategorySelect();
    renderCoursesList();
    renderCategoriesList();
    renderContactMessages();
    renderContactCardsEditor();
    renderSettingsForm();
  }

  // --- GLOBAL FOLLOWERS WRAPPERS ---
  global.renderList = async function () {
    if (!isAdminAuthenticated()) return;
    await loadFollowersData(false);
  };
  global.exportToExcel = async function () {
    if (!isAdminAuthenticated()) return;
    if (typeof global.exportToExcelFirebase === "function") {
      await global.exportToExcelFirebase();
    }
  };
  global.removeFollower = async function (index) {
    if (!isAdminAuthenticated()) return;
    if (typeof global.removeFollowerFirebase === "function") {
      await global.removeFollowerFirebase(index);
    }
  };

  // --- BOOTSTRAP ---
  document.addEventListener("DOMContentLoaded", () => {
    const sidebar = document.getElementById("admSidebar");
    const backdrop = document.getElementById("admSidebarBackdrop");
    const menuToggle = document.getElementById("admMenuToggle");
    const sidebarClose = document.getElementById("admSidebarClose");

    function openSidebar() {
      if (sidebar) sidebar.classList.add("open");
      if (backdrop) backdrop.classList.add("active");
    }
    function closeSidebar() {
      if (sidebar) sidebar.classList.remove("open");
      if (backdrop) backdrop.classList.remove("active");
    }

    if (menuToggle) menuToggle.addEventListener("click", openSidebar);
    if (sidebarClose) sidebarClose.addEventListener("click", closeSidebar);
    if (backdrop) backdrop.addEventListener("click", closeSidebar);

    document.querySelectorAll(".adm-nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        switchTab(btn.getAttribute("data-tab"));
        closeSidebar();
      });
    });

    document.querySelectorAll("[data-goto-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.getAttribute("data-goto-tab");
        if (t === "add-course") resetCourseForm();
        switchTab(t);
      });
    });

    // Confirmation modal
    document.getElementById("admConfirmCancelBtn")?.addEventListener("click", closeConfirmModal);
    document.getElementById("admConfirmOkBtn")?.addEventListener("click", async () => {
      const cb = confirmCallback;
      closeConfirmModal();
      if (typeof cb === "function") await cb();
    });

    // Auth Listener
    const syncAuth = () => {
      if (global.FCHFirebaseAuth && global.FCHFirebaseAuth.onAuthStateChanged) {
        global.FCHFirebaseAuth.onAuthStateChanged(async (user) => {
          if (!user) {
            adminAccessVerified = false;
            redirectToLogin();
            return;
          }
          const access = global.FCHFirebaseAuth.verifyAdminAccess
            ? await global.FCHFirebaseAuth.verifyAdminAccess(user)
            : { authorized: false };
          if (!access.authorized) {
            adminAccessVerified = false;
            try { await global.FCHFirebaseAuth.signOut(); } catch (e) {}
            redirectToLogin();
            return;
          }

          adminAccessVerified = true;
          currentAdminUser = user;
          document.getElementById("admAuthGate")?.classList.add("hidden");
          const shell = document.getElementById("admPortalShell");
          if (shell) shell.style.display = "flex";
          const emailSpan = document.getElementById("admSignedInEmailText");
          if (emailSpan) emailSpan.textContent = user.email || "Administrator";

          if (global.FCHAdminDB && !messagesUnsub) {
            messagesUnsub = global.FCHAdminDB.subscribeContactMessages((msgs) => {
              contactMessagesCache = msgs || [];
              renderAnalytics();
              renderContactMessages();
            });
          }
          if (global.FCHAdminDB && !logsUnsub) {
            logsUnsub = global.FCHAdminDB.subscribeAdminLogs((logs) => {
              adminLogsCache = logs || [];
              renderAnalytics();
            });
          }
          if (global.FCHAdminDB && global.FCHAdminDB.subscribeNotificationEvents && !notifEventsUnsub) {
            notifEventsUnsub = global.FCHAdminDB.subscribeNotificationEvents((events) => {
              notifEventsCache = events || [];
              renderNotificationManagement();
            });
          }

          if (global.FCHAdminDB && typeof global.FCHAdminDB.ensureDefaultOtherCategory === "function") {
            global.FCHAdminDB.ensureDefaultOtherCategory().catch(() => {});
          }

          refreshAllUI();
          global.renderList();
        });
      } else {
        setTimeout(syncAuth, 120);
      }
    };
    syncAuth();

    // Live catalog sync listener
    global.addEventListener("fch:catalog-updated", refreshAllUI);

    // Logout
    document.getElementById("admLogoutBtn")?.addEventListener("click", async () => {
      if (messagesUnsub) messagesUnsub();
      if (logsUnsub) logsUnsub();
      adminAccessVerified = false;
      try { await global.FCHFirebaseAuth.signOut(); } catch (e) {}
      redirectToLogin();
    });

    // Course filters & search
    ["admCourseSearch", "admCourseCatFilter", "admCourseVisFilter", "admCourseSort"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener(el.tagName === "SELECT" ? "change" : "input", renderCoursesList);
    });
    document.getElementById("admCatSearch")?.addEventListener("input", renderCategoriesList);
    document.getElementById("admMsgSearch")?.addEventListener("input", renderContactMessages);
    document.getElementById("admMsgFilter")?.addEventListener("change", renderContactMessages);
    document.getElementById("admFolSearch")?.addEventListener("input", renderFollowersTable);
    document.getElementById("admFolGenderFilter")?.addEventListener("change", renderFollowersTable);
    document.getElementById("admFolSort")?.addEventListener("change", renderFollowersTable);
    document.getElementById("admFolRefreshBtn")?.addEventListener("click", () => loadFollowersData(true));
    document.getElementById("admResetCourseFormBtn")?.addEventListener("click", () => {
      resetCourseForm();
      showToast("Course form reset.");
    });

    // Inline new category in Add Course
    const catSel = document.getElementById("admCourseCategory");
    const inlineCatBox = document.getElementById("admInlineNewCatBox");
    catSel?.addEventListener("change", () => {
      if (inlineCatBox) inlineCatBox.style.display = catSel.value === "__ADD_NEW__" ? "flex" : "none";
    });
    document.getElementById("admInlineAddCatBtn")?.addEventListener("click", async () => {
      if (!isAdminAuthenticated()) return;
      const inp = document.getElementById("admInlineNewCatInput");
      const name = (inp ? inp.value : "").trim();
      if (!name) return showToast("Enter a category name.", "error");
      try {
        const res = await global.FCHAdminDB.saveCategory({ name, icon: "fas fa-folder", visible: true }, true);
        if (inp) inp.value = "";
        if (inlineCatBox) inlineCatBox.style.display = "none";
        populateCourseCategorySelect(res.name);
        showToast(`Category "${res.name}" added.`);
      } catch (err) {
        showToast(err.message || "Failed to add category.", "error");
      }
    });

    // Thumbnail upload & preview
    ["admCourseUrl", "admCustomThumbUrl"].forEach((id) => {
      document.getElementById(id)?.addEventListener("input", updateCoursePreview);
    });
    ["admThumbAuto", "admThumbCustom"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", updateCoursePreview);
    });

    document.getElementById("admCustomThumbFile")?.addEventListener("change", async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file || !isAdminAuthenticated()) return;
      const statusEl = document.getElementById("admThumbUploadStatus");
      if (statusEl) statusEl.textContent = "Compressing & uploading image...";
      try {
        const cid = document.getElementById("admEditCourseId").value.trim() || "course";
        const res = await global.FCHAdminDB.uploadImage(file, "thumbnails", cid, (msg) => {
          if (statusEl) statusEl.textContent = msg;
        });
        document.getElementById("admCustomThumbUrl").value = res.url;
        document.getElementById("admThumbCustom").checked = true;
        updateCoursePreview();
        if (statusEl) statusEl.textContent = "Uploaded to GitHub (" + res.path + ").";
        showToast("Thumbnail uploaded & ready to save.");
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message || "Upload failed.";
        showToast(err.message || "Thumbnail upload failed.", "error");
      }
    });

    document.getElementById("admClearThumbBtn")?.addEventListener("click", () => {
      document.getElementById("admCustomThumbUrl").value = "";
      document.getElementById("admThumbAuto").checked = true;
      const f = document.getElementById("admCustomThumbFile");
      if (f) f.value = "";
      const statusEl = document.getElementById("admThumbUploadStatus");
      if (statusEl) statusEl.textContent = "";
      updateCoursePreview();
    });

    document.getElementById("admCourseCancelBtn")?.addEventListener("click", () => {
      resetCourseForm();
      switchTab("manage-courses");
    });

    // Save Course Form
    document.getElementById("admCourseForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isAdminAuthenticated()) return;

      const errEl = document.getElementById("admCourseFormError");
      const btn = document.getElementById("admCourseSubmitBtn");
      const editId = document.getElementById("admEditCourseId").value.trim();
      const name = document.getElementById("admCourseName").value.trim();
      const cat = document.getElementById("admCourseCategory").value;
      const lang = document.getElementById("admCourseLang").value;
      const desc = document.getElementById("admCourseDesc").value.trim();
      const url = document.getElementById("admCourseUrl").value.trim();
      const orderVal = Number(document.getElementById("admCourseOrder").value || 0);
      const visible = document.getElementById("admCourseVisible").checked;
      const featured = document.getElementById("admCourseFeatured").checked;
      const isCustomThumb = document.getElementById("admThumbCustom").checked;
      const customThumbUrl = document.getElementById("admCustomThumbUrl").value.trim();

      const parsed = FreeCourseYouTube.parseYouTubeUrl(url);
      if (!name || !cat || cat === "__ADD_NEW__" || !desc || !url) {
        if (errEl) {
          errEl.textContent = "Please fill in Course Name, Category, Description, and URL.";
          errEl.style.display = "block";
        }
        return;
      }

      // Duplicate check on creation
      if (!editId) {
        const dup = getAllCoursesSafe(true).find(
          (c) => String(c.name || "").trim().toLowerCase() === name.toLowerCase() && String(c.link || "").trim() === url
        );
        if (dup) {
          if (errEl) {
            errEl.textContent = "A course with this exact name and URL already exists.";
            errEl.style.display = "block";
          }
          return;
        }
      }

      if (errEl) errEl.style.display = "none";
      if (btn) { btn.disabled = true; btn.textContent = "Saving..."; }

      try {
        const existing = editId ? getAllCoursesSafe(true).find((c) => (c.id || c.name) === editId) : null;
        const isFirstPublish = Boolean(
          (!editId && visible) ||
          (editId && existing && existing.visible === false && visible && !existing.notifiedOnce)
        );
        const payload = Object.assign({}, existing || {}, {
          id: editId || ("course-" + Date.now()),
          name,
          category: cat,
          language: lang === "English" ? "English" : "Hindi",
          desc,
          link: url,
          order: Number.isFinite(orderVal) ? orderVal : 0,
          visible,
          featured,
          notifiedOnce: Boolean((existing && existing.notifiedOnce) || isFirstPublish),
          thumbnailMode: isCustomThumb ? "custom" : "auto",
          customThumbnail: isCustomThumb ? customThumbUrl : "",
          youtubeVideoId: parsed.videoId || ""
        });
        await global.FCHAdminDB.saveCourse(payload, !editId);
        showToast(editId ? "Course updated and synced to website!" : "Course created and published to website!");
        if (isFirstPublish) {
          dispatchCourseNotification(payload);
        }
        resetCourseForm();
        switchTab("manage-courses");
      } catch (err) {
        if (errEl) {
          errEl.textContent = err.message || "Failed to save course to Firestore.";
          errEl.style.display = "block";
        }
        showToast(err.message || "Save failed.", "error");
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = editId ? "Save Changes" : "Create Course";
        }
      }
    });

    // Toggle Add Category Form (Hidden by Default)
    const addCatCard = document.getElementById("admAddCategoryCard");
    const openAddCatBtn = document.getElementById("admOpenAddCatBtn");
    const closeAddCatForm = () => {
      if (addCatCard) addCatCard.style.display = "none";
      const form = document.getElementById("admAddCategoryForm");
      if (form) form.reset();
      const errEl = document.getElementById("admCatError");
      if (errEl) errEl.style.display = "none";
    };

    openAddCatBtn?.addEventListener("click", () => {
      if (addCatCard) {
        addCatCard.style.display = "block";
        document.getElementById("admNewCatName")?.focus();
      }
    });
    document.getElementById("admCancelAddCatBtn")?.addEventListener("click", closeAddCatForm);
    document.getElementById("admCancelAddCatFootBtn")?.addEventListener("click", closeAddCatForm);

    // Add Category Form
    document.getElementById("admAddCategoryForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isAdminAuthenticated()) return;
      const name = document.getElementById("admNewCatName").value.trim();
      const icon = document.getElementById("admNewCatIcon").value;
      const image = (document.getElementById("admNewCatImage") || {}).value || "";
      const errEl = document.getElementById("admCatError");

      if (!name) return;
      if (getAllCategoriesSafe(true).some((c) => c.name.toLowerCase() === name.toLowerCase())) {
        if (errEl) { errEl.textContent = "Category already exists."; errEl.style.display = "block"; }
        return;
      }
      if (errEl) errEl.style.display = "none";

      try {
        await global.FCHAdminDB.saveCategory({ name, icon, image: image.trim(), order: getAllCategoriesSafe(true).length, visible: true }, true);
        closeAddCatForm();
        showToast(`Category "${name}" created.`);
      } catch (err) {
        showToast(err.message || "Failed to create category.", "error");
      }
    });

    // Edit Category Modal Save
    document.getElementById("admCatEditCancelBtn")?.addEventListener("click", () => {
      document.getElementById("admCatEditModal").classList.remove("active");
    });
    document.getElementById("admCatEditForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isAdminAuthenticated()) return;
      const oldName = document.getElementById("admEditCatOldName").value;
      const catId = document.getElementById("admEditCatId").value;
      const newName = document.getElementById("admEditCatName").value.trim();
      const icon = document.getElementById("admEditCatIcon").value;
      const image = document.getElementById("admEditCatImage").value.trim();
      const visible = document.getElementById("admEditCatVisible").checked;
      if (!newName) return;

      const affected = getAllCoursesSafe(true).filter((c) => {
        const arr = Array.isArray(c.category) ? c.category : [c.category];
        return arr.includes(oldName);
      });

      try {
        await global.FCHAdminDB.updateCategoryAndCourses(catId, oldName, { name: newName, icon, image, visible }, affected);
        document.getElementById("admCatEditModal").classList.remove("active");
        showToast("Category updated and synced to website.");
      } catch (err) {
        showToast(err.message || "Failed to update category.", "error");
      }
    });

    // Delete Category Modal Confirm
    document.getElementById("admDelCatCancelBtn")?.addEventListener("click", () => {
      document.getElementById("admCatDeleteModal").classList.remove("active");
    });
    document.getElementById("admDelCatConfirmBtn")?.addEventListener("click", async () => {
      if (!isAdminAuthenticated()) return;
      const catId = document.getElementById("admDelCatId").value;
      const catName = document.getElementById("admDelCatName").value;
      const reassignTo = document.getElementById("admDelCatReassignSelect").value;
      const affected = getAllCoursesSafe(true).filter((c) => {
        const arr = Array.isArray(c.category) ? c.category : [c.category];
        return arr.includes(catName);
      });
      try {
        await global.FCHAdminDB.deleteCategorySafe(catId, catName, reassignTo, affected);
        document.getElementById("admCatDeleteModal").classList.remove("active");
        showToast(`Category "${catName}" deleted safely.`);
      } catch (err) {
        showToast(err.message || "Failed to delete category.", "error");
      }
    });

    // Save Contact Cards
    document.getElementById("admContactForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!isAdminAuthenticated()) return;
      const cards = FreeCourseYouTube.getContactCards();
      cards.forEach((card, idx) => {
        const urlEl = document.querySelector(`[data-con-url="${idx}"]`);
        const descEl = document.querySelector(`[data-con-desc="${idx}"]`);
        const visEl = document.querySelector(`[data-con-visible="${idx}"]`);
        if (urlEl) card.url = urlEl.value.trim() || card.url;
        if (descEl) card.desc = descEl.value.trim() || card.desc;
        if (visEl) card.visible = visEl.checked;
      });
      try {
        await global.FCHAdminDB.saveContactCards(cards);
        showToast("Contact cards saved to Firebase.");
      } catch (err) {
        showToast(err.message || "Failed to save contact settings.", "error");
      }
    });

    // Settings Draft Bindings (Inputs, Selects, Checkboxes, Primary Color Picker)
    document.querySelectorAll("[data-studio-key]").forEach((el) => {
      const evt = el.tagName === "SELECT" ? "change" : "input";
      el.addEventListener(evt, () => {
        if (!studioDraft) studioDraft = getPublishedSettings();
        const key = el.getAttribute("data-studio-key");
        studioDraft[key] = (el.type === "number" || key === "coursesPerPage") ? Number(el.value) : el.value;
        setStudioBadge("unsaved");
      });
    });

    document.querySelectorAll("[data-studio-bool]").forEach((cb) => {
      cb.addEventListener("change", () => {
        if (!studioDraft) studioDraft = getPublishedSettings();
        const key = cb.getAttribute("data-studio-bool");
        studioDraft[key] = cb.checked;
        setStudioBadge("unsaved");
      });
    });

    const pPicker = document.getElementById("admSetPrimaryColorPicker");
    const pText = document.getElementById("admSetPrimaryColor");
    pPicker?.addEventListener("input", () => {
      if (!studioDraft) studioDraft = getPublishedSettings();
      if (pText) pText.value = pPicker.value;
      studioDraft.primaryColor = pPicker.value;
      setStudioBadge("unsaved");
    });
    pText?.addEventListener("input", () => {
      if (/^#[0-9a-f]{6}$/i.test(pText.value) && pPicker) pPicker.value = pText.value;
    });

    // Logo & Hero Banner Image Upload / Clear
    const bindImageUpload = (fileId, clearId, folder, key) => {
      document.getElementById(fileId)?.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file || !isAdminAuthenticated()) return;
        showToast("Uploading image to GitHub...", "info");
        try {
          const res = await global.FCHAdminDB.uploadImage(file, folder, key);
          if (!studioDraft) studioDraft = getPublishedSettings();
          studioDraft[key] = res.url;
          setStudioBadge("unsaved");
          syncSettingsPreviews();
          showToast("Image uploaded to GitHub draft.");
        } catch (err) {
          showToast(err.message || "Image upload failed.", "error");
        }
      });
      document.getElementById(clearId)?.addEventListener("click", () => {
        if (!studioDraft) studioDraft = getPublishedSettings();
        studioDraft[key] = "";
        const f = document.getElementById(fileId);
        if (f) f.value = "";
        setStudioBadge("unsaved");
        syncSettingsPreviews();
      });
    };
    bindImageUpload("admSetLogoFile", "admClearLogoBtn", "logos", "logoUrl");
    bindImageUpload("admSetHeroImageFile", "admClearHeroBtn", "banners", "heroImage");

    // Reset Draft (Restore Last Published Settings)
    const handleResetDraft = async () => {
      if (!isAdminAuthenticated()) return;
      try {
        await global.FCHAdminDB.clearSettingsDraft();
        renderSettingsForm(true);
        showToast("Draft reset to last published settings.");
      } catch (err) {
        renderSettingsForm(true);
        showToast("Draft reverted locally.", "info");
      }
    };
    document.getElementById("admStudioResetBtn")?.addEventListener("click", handleResetDraft);
    document.getElementById("admStudioResetFootBtn")?.addEventListener("click", handleResetDraft);

    // Notification Management Controls
    document.getElementById("admNotifWorkerUrl")?.addEventListener("input", (e) => {
      try { sessionStorage.setItem("fch_worker_url", e.target.value.trim()); } catch (err) {}
    });
    document.getElementById("admNotifAdminSecret")?.addEventListener("input", (e) => {
      try { sessionStorage.setItem("fch_worker_admin_secret", e.target.value.trim()); } catch (err) {}
    });
    document.getElementById("admNotifRefreshBtn")?.addEventListener("click", renderNotificationManagement);

    document.getElementById("admNotifEnableDeviceBtn")?.addEventListener("click", async () => {
      const statusEl = document.getElementById("admNotifStatusText");
      if (!global.FCHPush) return;
      const res = await global.FCHPush.enablePushNotifications({ followerName: "Admin" });
      if (statusEl) {
        statusEl.textContent = res.ok ? "Admin device registered for test notifications!" : res.message;
        statusEl.style.color = res.ok ? "var(--adm-success)" : "var(--adm-danger)";
        statusEl.style.display = "block";
      }
      renderNotificationManagement();
    });

    document.getElementById("admNotifSendTestBtn")?.addEventListener("click", async () => {
      const statusEl = document.getElementById("admNotifStatusText");
      const btn = document.getElementById("admNotifSendTestBtn");
      const { workerUrl, secret } = getWorkerConfigFromUI();
      const targetAudience = document.getElementById("admNotifTargetAudience")?.value || "test";
      const customTitle = (document.getElementById("admNotifTitle")?.value || "").trim();
      const customBody = (document.getElementById("admNotifBody")?.value || "").trim();
      const adminToken = localStorage.getItem("fch_fcm_token") || "";

      let idToken = "";
      try {
        if (currentAdminUser && typeof currentAdminUser.getIdToken === "function") {
          idToken = await currentAdminUser.getIdToken();
        }
      } catch (e) {}

      if (!workerUrl || workerUrl.includes("YOUR_SUBDOMAIN") || (!secret && !idToken)) {
        if (statusEl) {
          statusEl.textContent = "Please enter your deployed Cloudflare Worker URL and Admin Secret.";
          statusEl.style.color = "var(--adm-danger)";
          statusEl.style.display = "block";
        }
        return;
      }

      if (targetAudience === "test") {
        if (!adminToken) {
          if (statusEl) {
            statusEl.textContent = "Click 'Register Admin Device' first to generate your device FCM token.";
            statusEl.style.color = "var(--adm-danger)";
            statusEl.style.display = "block";
          }
          return;
        }

        if (btn) btn.disabled = true;
        try {
          const headers = { "Content-Type": "application/json" };
          if (secret) headers["X-Admin-Secret"] = secret;
          if (idToken) headers["Authorization"] = "Bearer " + idToken;
          const res = await fetch(workerUrl.replace(/\/$/, "") + "/send-test-notification", {
            method: "POST",
            headers,
            body: JSON.stringify({
              adminToken,
              title: customTitle || undefined,
              body: customBody || undefined
            })
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || "Test notification failed");
          const evId = data.eventId || ("test-" + Date.now());
          if (global.FCHAdminDB && typeof global.FCHAdminDB.recordNotificationEvent === "function") {
            await global.FCHAdminDB.recordNotificationEvent(evId, {
              courseId: "test",
              title: customTitle || "Test Notification (Admin Device)",
              sentCount: 1,
              failedCount: 0,
              invalidTokensCount: 0,
              status: "completed"
            }).catch(() => {});
          }
          if (statusEl) {
            statusEl.textContent = `Test notification accepted by FCM (${evId}). Check your device notification.`;
            statusEl.style.color = "var(--adm-success)";
            statusEl.style.display = "block";
          }
          renderNotificationManagement();
        } catch (err) {
          if (global.FCHAdminDB && typeof global.FCHAdminDB.recordNotificationEvent === "function") {
            await global.FCHAdminDB.recordNotificationEvent("test-fail-" + Date.now(), {
              courseId: "test",
              title: customTitle || "Test Notification (Failed)",
              sentCount: 0,
              failedCount: 1,
              invalidTokensCount: 0,
              status: "failed"
            }).catch(() => {});
          }
          if (statusEl) {
            statusEl.textContent = err && err.message ? err.message : "Test notification failed.";
            statusEl.style.color = "var(--adm-danger)";
            statusEl.style.display = "block";
          }
        } finally {
          if (btn) btn.disabled = false;
        }
        return;
      }

      // All Followers (Eligible Registered Followers only)
      if (!customTitle || !customBody) {
        if (statusEl) {
          statusEl.textContent = "Please enter both a Notification Title and Notification Message for All Followers.";
          statusEl.style.color = "var(--adm-danger)";
          statusEl.style.display = "block";
        }
        return;
      }
      if (!global.confirm(`Send this push notification to all eligible active Followers?\n\nTitle: ${customTitle}`)) {
        return;
      }

      if (btn) btn.disabled = true;
      const eventId = "followers-" + Date.now();
      let cursor = null;
      let totalSent = 0;
      let totalFailed = 0;
      let totalInvalid = 0;

      try {
        let hasMore = true;
        let guard = 0;
        while (hasMore && guard < 25) {
          guard += 1;
          const headers = { "Content-Type": "application/json" };
          if (secret) headers["X-Admin-Secret"] = secret;
          if (idToken) headers["Authorization"] = "Bearer " + idToken;
          const res = await fetch(workerUrl.replace(/\/$/, ""), {
            method: "POST",
            headers,
            body: JSON.stringify({
              eventId,
              courseId: "followers-broadcast",
              targetAudience: "followers",
              title: customTitle,
              body: customBody,
              targetUrl: "./sections/Courses.html",
              cursor,
              batchSize: 20,
              prevSent: totalSent,
              prevFailed: totalFailed,
              prevInvalid: totalInvalid
            })
          });
          const data = await res.json();
          if (!res.ok || !data.ok) throw new Error(data.error || "Followers broadcast failed");
          totalSent += Number(data.sent || 0);
          totalFailed += Number(data.failed || 0);
          totalInvalid += Number(data.invalidTokens || 0);
          hasMore = Boolean(data.hasMore);
          cursor = data.nextCursor || null;
        }
        if (statusEl) {
          statusEl.textContent = `Followers broadcast completed (${eventId}) — Accepted by FCM: ${totalSent}, Failed: ${totalFailed}, Invalid cleaned: ${totalInvalid}.`;
          statusEl.style.color = "var(--adm-success)";
          statusEl.style.display = "block";
        }
        renderNotificationManagement();
      } catch (err) {
        if (statusEl) {
          statusEl.textContent = err && err.message ? err.message : "Followers broadcast failed.";
          statusEl.style.color = "var(--adm-danger)";
          statusEl.style.display = "block";
        }
      } finally {
        if (btn) btn.disabled = false;
      }
    });

    // Save Changes (Save as Draft in Firestore)
    const saveDraftSettings = async () => {
      if (!isAdminAuthenticated() || !studioDraft) return;
      const topBtn = document.getElementById("admStudioSaveDraftBtn");
      const footBtn = document.getElementById("admStudioSaveFootBtn");
      [topBtn, footBtn].forEach((b) => { if (b) b.disabled = true; });
      try {
        await global.FCHAdminDB.saveSettingsDraft(studioDraft);
        setStudioBadge("draft-saved");
        showToast("Settings draft saved in Firebase (not yet published).");
      } catch (err) {
        showToast(err.message || "Failed to save draft.", "error");
      } finally {
        [topBtn, footBtn].forEach((b) => { if (b) b.disabled = false; });
      }
    };
    document.getElementById("admStudioSaveDraftBtn")?.addEventListener("click", saveDraftSettings);
    document.getElementById("admSiteSettingsForm")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      await saveDraftSettings();
    });

    // Publish Changes (Apply to Public Website)
    const publishStudioSettings = async () => {
      if (!isAdminAuthenticated() || !studioDraft) return;
      const topBtn = document.getElementById("admStudioPublishBtn");
      const footBtn = document.getElementById("admStudioPublishFootBtn");
      [topBtn, footBtn].forEach((b) => { if (b) b.disabled = true; });
      try {
        studioDraft.navItems = normalizeAdminNavItems(studioDraft.navItems);
        await global.FCHAdminDB.saveSiteSettings(studioDraft);
        try {
          localStorage.setItem("fch_cached_nav_items", JSON.stringify(studioDraft.navItems));
        } catch (e) {}
        setStudioBadge("published");
        showToast("Settings published to live website!");
      } catch (err) {
        showToast(err.message || "Failed to publish settings.", "error");
      } finally {
        [topBtn, footBtn].forEach((b) => { if (b) b.disabled = false; });
      }
    };
    document.getElementById("admStudioPublishBtn")?.addEventListener("click", publishStudioSettings);
    document.getElementById("admStudioPublishFootBtn")?.addEventListener("click", publishStudioSettings);
  });
})(window);
