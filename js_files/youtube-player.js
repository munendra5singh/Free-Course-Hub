/**
 * FreeCourseHub - YouTube URL Parser & In-Site Course Player Helpers
 * Supports standard watch URLs, Shorts, youtu.be, embed, and playlist URLs.
 */
(function (global) {
    "use strict";

    /**
     * Extracts YouTube video ID and/or playlist ID from any YouTube URL format.
     * @param {string} rawUrl
     * @returns {{
     *   isYouTube: boolean,
     *   videoId: string|null,
     *   playlistId: string|null,
     *   embedUrl: string|null,
     *   type: 'video'|'playlist'|null
     * }}
     */
    function parseYouTubeUrl(rawUrl) {
        const empty = {
            isYouTube: false,
            videoId: null,
            playlistId: null,
            embedUrl: null,
            type: null
        };

        if (!rawUrl || typeof rawUrl !== "string") return empty;

        let url;
        try {
            url = new URL(rawUrl.trim());
        } catch (e) {
            return empty;
        }

        const host = url.hostname.replace(/^www\./i, "").toLowerCase();
        const isYouTubeHost =
            host === "youtube.com" ||
            host === "m.youtube.com" ||
            host === "music.youtube.com" ||
            host === "youtu.be" ||
            host === "youtube-nocookie.com";

        if (!isYouTubeHost) return empty;

        let videoId = null;
        const playlistId = sanitizeId(url.searchParams.get("list"));

        if (host === "youtu.be") {
            const seg = url.pathname.split("/").filter(Boolean)[0];
            videoId = sanitizeId(seg);
        } else {
            const pathParts = url.pathname.split("/").filter(Boolean);
            if (url.pathname === "/watch" || url.searchParams.has("v")) {
                videoId = sanitizeId(url.searchParams.get("v"));
            } else if (pathParts[0] === "shorts" && pathParts[1]) {
                videoId = sanitizeId(pathParts[1]);
            } else if (pathParts[0] === "embed" && pathParts[1] && pathParts[1] !== "videoseries") {
                videoId = sanitizeId(pathParts[1]);
            } else if (pathParts[0] === "live" && pathParts[1]) {
                videoId = sanitizeId(pathParts[1]);
            }
        }

        if (!videoId && !playlistId) return empty;

        let embedUrl = null;
        let type = null;

        if (videoId) {
            embedUrl = "https://www.youtube.com/embed/" + encodeURIComponent(videoId);
            if (playlistId) {
                embedUrl += "?list=" + encodeURIComponent(playlistId);
            }
            type = playlistId ? "playlist" : "video";
        } else if (playlistId) {
            embedUrl = "https://www.youtube.com/embed/videoseries?list=" + encodeURIComponent(playlistId);
            type = "playlist";
        }

        return {
            isYouTube: true,
            videoId: videoId,
            playlistId: playlistId,
            embedUrl: embedUrl,
            type: type
        };
    }

    function sanitizeId(value) {
        if (!value || typeof value !== "string") return null;
        const cleaned = value.trim();
        return /^[A-Za-z0-9_-]+$/.test(cleaned) ? cleaned : null;
    }

    /**
     * Checks if a course object uses YouTube video(s) or playlist(s).
     * @param {object} course
     * @returns {boolean}
     */
    function isYouTubeCourse(course) {
        if (!course) return false;
        if (Array.isArray(course.lessons) && course.lessons.length > 0) {
            return course.lessons.some(function (lesson) {
                const url = typeof lesson === "string" ? lesson : lesson && lesson.url;
                return parseYouTubeUrl(url).isYouTube;
            });
        }
        return parseYouTubeUrl(course.link).isYouTube;
    }

    /**
     * Returns the in-site player URL for a YouTube course, or the original link for non-YouTube courses.
     * @param {object} course
     * @param {string} playerPagePath Path to course-player.html (e.g. "sections/course-player.html" or "course-player.html")
     * @returns {{ href: string, isInternal: boolean }}
     */
    function getCourseNavigation(course, playerPagePath) {
        const base = playerPagePath || "course-player.html";
        if (isYouTubeCourse(course)) {
            const identifier = course.id || course.name || "";
            return {
                href: base + "?id=" + encodeURIComponent(identifier),
                isInternal: true
            };
        }
        return {
            href: (course && course.link) ? course.link : "#",
            isInternal: false
        };
    }

    /**
     * Builds HTML attributes for a course action button/link.
     * YouTube courses open inside the website (same tab); external non-YouTube courses keep target="_blank".
     * @param {object} course
     * @param {string} playerPagePath
     * @returns {string}
     */
    function getCourseLinkAttrs(course, playerPagePath) {
        const nav = getCourseNavigation(course, playerPagePath);
        if (nav.isInternal) {
            return 'href="' + nav.href + '"';
        }
        return 'href="' + nav.href + '" target="_blank" rel="noopener noreferrer"';
    }

    const DEFAULT_THUMBNAIL_FALLBACK =
        "data:image/svg+xml;charset=UTF-8," +
        encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450">' +
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#312e81"/>' +
            '</linearGradient></defs>' +
            '<rect width="800" height="450" fill="url(#g)"/>' +
            '<circle cx="400" cy="205" r="46" fill="rgba(255,255,255,0.14)" stroke="rgba(255,255,255,0.35)" stroke-width="2"/>' +
            '<polygon points="388,185 388,225 422,205" fill="#ffffff"/>' +
            '<text x="400" y="290" font-family="Segoe UI,Arial,sans-serif" font-size="22" font-weight="700" fill="#e2e8f0" text-anchor="middle">FreeCourseHub</text>' +
            '</svg>'
        );

    const OVERRIDES_KEY = "fch_thumbnail_overrides";
    const CUSTOM_COURSES_KEY = "fch_custom_courses";

    function loadThumbnailOverrides() {
        try {
            return JSON.parse(localStorage.getItem(OVERRIDES_KEY)) || {};
        } catch (e) {
            return {};
        }
    }

    function saveThumbnailOverride(courseId, overrideData) {
        if (!courseId) return;
        const all = loadThumbnailOverrides();
        if (!overrideData) {
            delete all[courseId];
        } else {
            all[courseId] = overrideData;
        }
        try {
            localStorage.setItem(OVERRIDES_KEY, JSON.stringify(all));
        } catch (e) {}
    }

    function loadCustomCourses() {
        try {
            const list = JSON.parse(localStorage.getItem(CUSTOM_COURSES_KEY));
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function saveCustomCourse(courseObj) {
        if (!courseObj || !courseObj.name) return null;
        const list = loadCustomCourses();
        const id = courseObj.id || ("course-custom-" + Date.now());
        courseObj.id = id;
        const idx = list.findIndex(function (c) { return c.id === id; });
        if (idx > -1) {
            list[idx] = courseObj;
        } else {
            list.unshift(courseObj);
        }
        try {
            localStorage.setItem(CUSTOM_COURSES_KEY, JSON.stringify(list));
        } catch (e) {}
        syncMergedCourses();
        return courseObj;
    }

    function extractYouTubeVideoId(course) {
        if (!course) return null;
        const parsed = parseYouTubeUrl(course.link);
        if (parsed.videoId) return parsed.videoId;
        if (Array.isArray(course.lessons) && course.lessons.length > 0) {
            for (let i = 0; i < course.lessons.length; i++) {
                const u = typeof course.lessons[i] === "string" ? course.lessons[i] : (course.lessons[i] && course.lessons[i].url);
                const p = parseYouTubeUrl(u);
                if (p.videoId) return p.videoId;
            }
        }
        if (course.youtubeVideoId && sanitizeId(course.youtubeVideoId)) {
            return sanitizeId(course.youtubeVideoId);
        }
        return null;
    }

    function getYouTubeThumbnailUrl(videoId, quality) {
        if (!videoId) return null;
        const q = quality || "hqdefault";
        return "https://i.ytimg.com/vi/" + encodeURIComponent(videoId) + "/" + q + ".jpg";
    }

    function applyCourseOverrides(course) {
        if (!course) return course;
        const id = course.id || course.name;
        const overrides = loadThumbnailOverrides();
        const ov = overrides[id];
        if (!ov) return course;
        return Object.assign({}, course, ov);
    }

    const PLAYLIST_THUMB_CACHE_KEY = "fch_yt_pl_thumbs_v1";
    const playlistThumbMemoryCache = Object.create(null);
    const pendingPlaylistThumbLookups = Object.create(null);

    function getCachedPlaylistThumbnail(playlistId) {
        if (!playlistId) return "";
        if (playlistThumbMemoryCache[playlistId]) return playlistThumbMemoryCache[playlistId];
        try {
            const stored = JSON.parse(localStorage.getItem(PLAYLIST_THUMB_CACHE_KEY) || "{}");
            if (stored && typeof stored[playlistId] === "string" && stored[playlistId]) {
                playlistThumbMemoryCache[playlistId] = stored[playlistId];
                return stored[playlistId];
            }
        } catch (e) {}
        return "";
    }

    function setCachedPlaylistThumbnail(playlistId, url) {
        if (!playlistId || !url) return;
        playlistThumbMemoryCache[playlistId] = url;
        try {
            const stored = JSON.parse(localStorage.getItem(PLAYLIST_THUMB_CACHE_KEY) || "{}");
            stored[playlistId] = url;
            localStorage.setItem(PLAYLIST_THUMB_CACHE_KEY, JSON.stringify(stored));
        } catch (e) {}
    }

    function resolvePlaylistThumbnailAsync(playlistId) {
        if (!playlistId) return Promise.resolve("");
        const cached = getCachedPlaylistThumbnail(playlistId);
        if (cached) return Promise.resolve(cached);
        if (pendingPlaylistThumbLookups[playlistId]) return pendingPlaylistThumbLookups[playlistId];

        const oembedUrl =
            "https://www.youtube.com/oembed?url=" +
            encodeURIComponent("https://www.youtube.com/playlist?list=" + playlistId) +
            "&format=json";

        pendingPlaylistThumbLookups[playlistId] = fetch(oembedUrl)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                const thumb = data && typeof data.thumbnail_url === "string" ? data.thumbnail_url : "";
                if (!thumb) return "";
                setCachedPlaylistThumbnail(playlistId, thumb);
                if (typeof document !== "undefined") {
                    document.querySelectorAll('img[data-yt-pl="' + playlistId + '"]').forEach((img) => {
                        const cur = img.getAttribute("src") || "";
                        if (!cur || cur === DEFAULT_THUMBNAIL_FALLBACK || img.getAttribute("data-fb-step") === "pl") {
                            img.setAttribute("data-fb-step", "2");
                            img.src = thumb;
                        }
                    });
                }
                return thumb;
            })
            .catch(() => "");

        return pendingPlaylistThumbLookups[playlistId];
    }

    function resolveCourseThumbnail(rawCourse) {
        const course = applyCourseOverrides(rawCourse);
        if (!course) return DEFAULT_THUMBNAIL_FALLBACK;

        const mode = course.thumbnailMode;
        const customThumb = (course.customThumbnail || "").trim();
        const videoId = extractYouTubeVideoId(course);
        const parsedYt = parseYouTubeUrl(course.link || "");
        const playlistId = parsedYt && parsedYt.playlistId ? parsedYt.playlistId : "";

        // Priority 1: Explicit custom thumbnail
        if (mode === "custom" && customThumb) {
            return customThumb;
        }
        if (mode !== "auto" && customThumb) {
            return customThumb;
        }

        // Priority 2: Automatic YouTube thumbnail when mode is "auto" or no manual img exists
        if (mode === "auto" || !course.img) {
            if (videoId) {
                return getYouTubeThumbnailUrl(videoId, "hqdefault");
            }
            if (playlistId) {
                const cachedPlThumb = getCachedPlaylistThumbnail(playlistId);
                if (cachedPlThumb) return cachedPlThumb;
                resolvePlaylistThumbnailAsync(playlistId);
            }
            return DEFAULT_THUMBNAIL_FALLBACK;
        }

        // Existing curated course img
        return course.img || DEFAULT_THUMBNAIL_FALLBACK;
    }

    function handleThumbnailError(imgEl) {
        if (!imgEl) return;
        const step = Number(imgEl.getAttribute("data-fb-step") || "0");
        const vid = imgEl.getAttribute("data-yt-vid") || "";
        const plId = imgEl.getAttribute("data-yt-pl") || "";
        const curSrc = imgEl.getAttribute("src") || "";

        if (curSrc.includes("https://freecoursehub.xyz/assets/") && !imgEl.getAttribute("data-rel-tried")) {
            imgEl.setAttribute("data-rel-tried", "1");
            const prefix = (typeof window !== "undefined" && window.location && window.location.pathname.toLowerCase().includes("/sections/")) ? "../" : "./";
            imgEl.src = prefix + curSrc.split("https://freecoursehub.xyz/")[1];
            return;
        }

        if (vid && step === 0) {
            imgEl.setAttribute("data-fb-step", "1");
            imgEl.src = getYouTubeThumbnailUrl(vid, "mqdefault");
            return;
        }
        if (plId && step < 2) {
            const cachedPl = getCachedPlaylistThumbnail(plId);
            if (cachedPl) {
                imgEl.setAttribute("data-fb-step", "2");
                imgEl.src = cachedPl;
                return;
            }
            imgEl.setAttribute("data-fb-step", "pl");
            imgEl.onerror = null;
            imgEl.src = DEFAULT_THUMBNAIL_FALLBACK;
            resolvePlaylistThumbnailAsync(plId);
            return;
        }
        if (step < 2) {
            imgEl.setAttribute("data-fb-step", "2");
            imgEl.onerror = null;
            imgEl.src = DEFAULT_THUMBNAIL_FALLBACK;
        }
    }

    function getCourseImageAttrs(rawCourse) {
        const course = applyCourseOverrides(rawCourse);
        const src = resolveCourseThumbnail(course);
        const vid = extractYouTubeVideoId(course) || "";
        const parsedYt = parseYouTubeUrl(course.link || "");
        const plId = parsedYt && parsedYt.playlistId ? parsedYt.playlistId : "";
        return 'src="' + src.replace(/"/g, "&quot;") + '" data-yt-vid="' + vid + '" data-yt-pl="' + plId + '" onerror="FreeCourseYouTube.handleThumbnailError(this)"';
    }

    const DELETED_COURSES_KEY = "fch_deleted_courses";
    const CUSTOM_CATEGORIES_KEY = "fch_custom_categories";
    const CONTACT_CONFIG_KEY = "fch_contact_config";

    function loadDeletedCourseIds() {
        try {
            const list = JSON.parse(localStorage.getItem(DELETED_COURSES_KEY));
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function deleteCourse(courseId) {
        if (!courseId) return;
        const customList = loadCustomCourses();
        const isCustom = customList.some(function (c) { return (c.id || c.name) === courseId; });
        if (isCustom) {
            const filtered = customList.filter(function (c) { return (c.id || c.name) !== courseId; });
            try { localStorage.setItem(CUSTOM_CATEGORIES_KEY === "" ? "" : CUSTOM_COURSES_KEY, JSON.stringify(filtered)); } catch (e) {}
        } else {
            const deleted = loadDeletedCourseIds();
            if (!deleted.includes(courseId)) {
                deleted.push(courseId);
                try { localStorage.setItem(DELETED_COURSES_KEY, JSON.stringify(deleted)); } catch (e) {}
            }
        }
        saveThumbnailOverride(courseId, null);
        syncMergedCourses();
    }

    function updateCourse(courseId, fields) {
        if (!courseId || !fields) return null;
        const customList = loadCustomCourses();
        const idx = customList.findIndex(function (c) { return (c.id || c.name) === courseId; });
        if (idx > -1) {
            customList[idx] = Object.assign({}, customList[idx], fields, { id: courseId });
            try { localStorage.setItem(CUSTOM_COURSES_KEY, JSON.stringify(customList)); } catch (e) {}
        } else {
            const existingOv = loadThumbnailOverrides()[courseId] || {};
            saveThumbnailOverride(courseId, Object.assign({}, existingOv, fields));
        }
        syncMergedCourses();
        return true;
    }

    function loadCustomCategories() {
        try {
            const list = JSON.parse(localStorage.getItem(CUSTOM_CATEGORIES_KEY));
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function saveCustomCategories(list) {
        try {
            localStorage.setItem(CUSTOM_CATEGORIES_KEY, JSON.stringify(list));
        } catch (e) {}
    }

    function getMasterCoursesRef() {
        if (typeof allCoursesMasterData !== "undefined" && Array.isArray(allCoursesMasterData)) {
            return allCoursesMasterData;
        }
        if (Array.isArray(global.allCoursesMasterData)) {
            return global.allCoursesMasterData;
        }
        return null;
    }

    function getAllCategories() {
        const map = {};
        const customList = loadCustomCategories();
        customList.forEach(function (cat) {
            if (cat && cat.name) {
                map[cat.name] = {
                    name: cat.name,
                    icon: cat.icon || "fas fa-folder",
                    count: 0,
                    isCustom: true
                };
            }
        });

        const courses = getMasterCoursesRef() || [];
        courses.forEach(function (c) {
            const cats = Array.isArray(c.category) ? c.category : [c.category || "General"];
            cats.forEach(function (catName) {
                const clean = String(catName || "").trim();
                if (!clean) return;
                if (!map[clean]) {
                    map[clean] = {
                        name: clean,
                        icon: "fas fa-layer-group",
                        count: 0,
                        isCustom: false
                    };
                }
                map[clean].count += 1;
            });
        });

        return Object.keys(map).map(function (k) { return map[k]; });
    }

    function addCategory(name, icon) {
        const clean = String(name || "").trim();
        if (!clean) return { ok: false, message: "Category name is required." };
        const existing = getAllCategories().some(function (c) {
            return c.name.toLowerCase() === clean.toLowerCase();
        });
        if (existing) return { ok: false, message: "Category already exists." };
        const list = loadCustomCategories();
        list.push({ name: clean, icon: icon || "fas fa-folder" });
        saveCustomCategories(list);
        return { ok: true, name: clean };
    }

    function updateCategory(oldName, newName, icon) {
        const cleanNew = String(newName || "").trim();
        if (!cleanNew) return { ok: false, message: "Category name is required." };

        const list = loadCustomCategories();
        const idx = list.findIndex(function (c) { return c.name === oldName; });
        if (idx > -1) {
            list[idx].name = cleanNew;
            if (icon) list[idx].icon = icon;
        } else {
            list.push({ name: cleanNew, icon: icon || "fas fa-folder" });
        }
        saveCustomCategories(list);

        const masterRef = getMasterCoursesRef();
        if (oldName !== cleanNew && masterRef) {
            masterRef.forEach(function (c) {
                const cats = Array.isArray(c.category) ? c.category.slice() : [c.category];
                let changed = false;
                const nextCats = cats.map(function (item) {
                    if (item === oldName) {
                        changed = true;
                        return cleanNew;
                    }
                    return item;
                });
                if (changed) {
                    updateCourse(c.id || c.name, {
                        category: Array.isArray(c.category) ? nextCats : nextCats[0]
                    });
                }
            });
        }
        return { ok: true };
    }

    function deleteCategory(name) {
        if (String(name || "").trim().toLowerCase() === "other") {
            return { ok: false, message: "The default \"Other\" category cannot be deleted." };
        }
        const all = getAllCategories();
        const target = all.find(function (c) { return c.name === name; });
        if (target && target.count > 0) {
            return {
                ok: false,
                message: "Cannot delete \"" + name + "\" because " + target.count + " course(s) belong to it. Reassign or delete those courses first."
            };
        }
        const list = loadCustomCategories().filter(function (c) { return c.name !== name; });
        saveCustomCategories(list);
        return { ok: true };
    }

    const DEFAULT_CONTACT_CARDS = [
        {
            id: "youtube",
            title: "YouTube Channel",
            icon: "fab fa-youtube",
            color: "#FF0000",
            url: "https://www.youtube.com/@songlyric7953",
            desc: "Watch tutorials and free courses.",
            visible: true
        },
        {
            id: "github",
            title: "GitHub",
            icon: "fab fa-github",
            color: "#0f172a",
            url: "https://github.com/munendra5singh",
            desc: "Source codes and repositories.",
            visible: true
        },
        {
            id: "linkedin",
            title: "LinkedIn",
            icon: "fab fa-linkedin",
            color: "#0077B5",
            url: "https://www.linkedin.com/in/munendra-singh-7706443b3/",
            desc: "Professional network and profile.",
            visible: true
        },
        {
            id: "email",
            title: "Email Directly",
            icon: "fas fa-envelope",
            color: "#EA4335",
            url: "mailto:singh2005munendra@gmail.com",
            desc: "singh2005munendra@gmail.com",
            visible: true
        }
    ];

    const DEFAULT_SITE_SETTINGS = {
        // A. Website Appearance
        siteTitle: "FreeCourseHub",
        logoUrl: "",
        primaryColor: "#4f46e5",
        defaultTheme: "light",
        fontFamily: "system",
        // B. Homepage
        heroHeading: "Learn New Skills For Free",
        heroSubheading: "Curated, verified free courses in Programming, AI, Data Analytics, Design & more.",
        heroPrimaryBtnText: "Explore Courses",
        heroImage: "",
        showFeaturedFirst: true,
        coursesPerPage: 6,
        // C. Navigation Menu
        navItems: [
            { id: "home", label: "Home", href: "index.html", visible: true },
            { id: "courses", label: "Courses", href: "sections/Courses.html", visible: true },
            { id: "favorites", label: "My Learning", href: "sections/favorites.html", visible: true },
            { id: "blog", label: "Blog", href: "sections/blog.html", visible: true },
            { id: "about", label: "About", href: "sections/about.html", visible: true },
            { id: "contact", label: "Contact", href: "sections/contact.html", visible: true }
        ],
        // D. General Settings
        seoTitle: "FreeCourseHub - Free Online Learning Directory",
        tagline: "Curated, verified free online courses and learning roadmaps.",
        defaultLanguage: "Hindi",
        copyrightText: "© 2026 FreeCourseHub. All rights reserved."
    };

    const remoteState = {
        synced: false,
        coursesMap: null,
        categoriesList: null,
        contactCards: null,
        siteSettings: null
    };

    function getSiteSettings() {
        return Object.assign({}, DEFAULT_SITE_SETTINGS, remoteState.siteSettings || {});
    }

    function getContactCards() {
        if (Array.isArray(remoteState.contactCards) && remoteState.contactCards.length > 0) {
            return remoteState.contactCards.map(function (c) { return Object.assign({}, c); });
        }
        try {
            const saved = JSON.parse(localStorage.getItem(CONTACT_CONFIG_KEY));
            if (Array.isArray(saved) && saved.length === 4) {
                return saved;
            }
        } catch (e) {}
        return DEFAULT_CONTACT_CARDS.map(function (c) { return Object.assign({}, c); });
    }

    function saveContactCards(cards) {
        if (!Array.isArray(cards)) return;
        remoteState.contactCards = cards.map(function (c) { return Object.assign({}, c); });
        try {
            localStorage.setItem(CONTACT_CONFIG_KEY, JSON.stringify(cards));
        } catch (e) {}
    }

    function computeMergedCourses(includeHidden) {
        const masterRef = getMasterCoursesRef();
        if (!masterRef && !global.__baseAllCoursesMasterData) return [];
        if (!global.__baseAllCoursesMasterData && masterRef) {
            global.__baseAllCoursesMasterData = masterRef.slice();
        }
        const baseList = global.__baseAllCoursesMasterData || [];

        let combined = [];
        if (remoteState.synced && remoteState.coursesMap) {
            const seenIds = {};
            const remoteItems = [];
            Object.keys(remoteState.coursesMap).forEach(function (cid) {
                const item = remoteState.coursesMap[cid];
                if (item && !item.deleted) {
                    remoteItems.push(Object.assign({}, item, { id: item.id || cid }));
                }
                seenIds[cid] = true;
            });

            const baseRemaining = baseList
                .filter(function (b) { return !seenIds[b.id || b.name]; })
                .map(function (b, idx) {
                    return Object.assign({}, b, {
                        visible: b.visible !== false,
                        featured: Boolean(b.featured),
                        order: typeof b.order === "number" ? b.order : 1000 + idx
                    });
                });

            combined = remoteItems.concat(baseRemaining);
        } else {
            const deletedIds = loadDeletedCourseIds();
            const customList = loadCustomCourses();
            combined = customList
                .concat(baseList)
                .filter(function (c) { return !deletedIds.includes(c.id || c.name); })
                .map(applyCourseOverrides);
        }

        if (!includeHidden) {
            combined = combined.filter(function (c) { return c.visible !== false; });
        }

        const settings = getSiteSettings();
        combined.sort(function (a, b) {
            if (!includeHidden && settings.showFeaturedFirst) {
                const fa = a.featured ? 1 : 0;
                const fb = b.featured ? 1 : 0;
                if (fa !== fb) return fb - fa;
            }
            const oa = typeof a.order === "number" ? a.order : 99999;
            const ob = typeof b.order === "number" ? b.order : 99999;
            if (oa !== ob) return oa - ob;
            return 0;
        });

        return combined;
    }

    function getAllCourses(includeHidden) {
        return computeMergedCourses(Boolean(includeHidden));
    }

    function syncMergedCourses() {
        const masterRef = getMasterCoursesRef();
        if (!masterRef) return;
        const visibleCourses = computeMergedCourses(false);
        masterRef.length = 0;
        Array.prototype.push.apply(masterRef, visibleCourses);
        try {
            global.dispatchEvent(new CustomEvent("fch:catalog-updated", {
                detail: {
                    courses: visibleCourses,
                    settings: getSiteSettings()
                }
            }));
        } catch (e) {}
    }

    function setRemoteState(partial) {
        if (!partial || typeof partial !== "object") return;
        remoteState.synced = true;
        if (partial.coursesMap !== undefined) remoteState.coursesMap = partial.coursesMap;
        if (partial.categoriesList !== undefined) remoteState.categoriesList = partial.categoriesList;
        if (partial.contactCards !== undefined) remoteState.contactCards = partial.contactCards;
        if (partial.siteSettings !== undefined) remoteState.siteSettings = partial.siteSettings;
        syncMergedCourses();
    }

    function getAllCategoriesEnhanced(includeHidden) {
        const map = {};
        const remoteCats = Array.isArray(remoteState.categoriesList) ? remoteState.categoriesList : null;

        if (remoteCats) {
            remoteCats.forEach(function (cat, idx) {
                if (cat && cat.name && !cat.deleted) {
                    map[cat.name] = {
                        id: cat.id || cat.name,
                        name: cat.name,
                        icon: cat.icon || "fas fa-folder",
                        image: cat.image || "",
                        order: typeof cat.order === "number" ? cat.order : idx,
                        visible: cat.visible !== false,
                        count: 0,
                        isCustom: true
                    };
                }
            });
        } else {
            const customList = loadCustomCategories();
            customList.forEach(function (cat, idx) {
                if (cat && cat.name) {
                    map[cat.name] = {
                        id: cat.id || cat.name,
                        name: cat.name,
                        icon: cat.icon || "fas fa-folder",
                        image: cat.image || "",
                        order: typeof cat.order === "number" ? cat.order : idx,
                        visible: cat.visible !== false,
                        count: 0,
                        isCustom: true
                    };
                }
            });
        }

        const hasOther = Object.keys(map).some(function (k) {
            return k.toLowerCase() === "other" || (map[k] && map[k].id === "other");
        });
        if (!hasOther) {
            map["Other"] = {
                id: "other",
                name: "Other",
                icon: "fas fa-folder-open",
                image: "",
                order: 9999,
                visible: true,
                count: 0,
                isDefault: true,
                isCustom: false
            };
        } else {
            Object.keys(map).forEach(function (k) {
                if (k.toLowerCase() === "other" || (map[k] && map[k].id === "other")) {
                    map[k].id = "other";
                    map[k].isDefault = true;
                }
            });
        }

        const courses = getAllCourses(Boolean(includeHidden));
        courses.forEach(function (c) {
            const cats = Array.isArray(c.category) ? c.category : [c.category || "General"];
            cats.forEach(function (catName) {
                const clean = String(catName || "").trim();
                if (!clean) return;
                if (!map[clean]) {
                    map[clean] = {
                        id: clean.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
                        name: clean,
                        icon: "fas fa-layer-group",
                        image: "",
                        order: 1000,
                        visible: true,
                        count: 0,
                        isCustom: false
                    };
                }
                map[clean].count += 1;
            });
        });

        let result = Object.keys(map).map(function (k) { return map[k]; });
        if (!includeHidden) {
            result = result.filter(function (c) { return c.visible !== false; });
        }
        result.sort(function (a, b) {
            return (a.order || 0) - (b.order || 0);
        });
        return result;
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", syncMergedCourses);
    } else {
        syncMergedCourses();
    }

    global.FreeCourseYouTube = {
        parseYouTubeUrl: parseYouTubeUrl,
        isYouTubeCourse: isYouTubeCourse,
        getCourseNavigation: getCourseNavigation,
        getCourseLinkAttrs: getCourseLinkAttrs,
        extractYouTubeVideoId: extractYouTubeVideoId,
        getYouTubeThumbnailUrl: getYouTubeThumbnailUrl,
        resolveCourseThumbnail: resolveCourseThumbnail,
        handleThumbnailError: handleThumbnailError,
        getCourseImageAttrs: getCourseImageAttrs,
        saveThumbnailOverride: saveThumbnailOverride,
        loadThumbnailOverrides: loadThumbnailOverrides,
        saveCustomCourse: saveCustomCourse,
        updateCourse: updateCourse,
        deleteCourse: deleteCourse,
        getAllCourses: getAllCourses,
        getAllCategories: getAllCategoriesEnhanced,
        addCategory: addCategory,
        updateCategory: updateCategory,
        deleteCategory: deleteCategory,
        getContactCards: getContactCards,
        saveContactCards: saveContactCards,
        getSiteSettings: getSiteSettings,
        setRemoteState: setRemoteState,
        syncMergedCourses: syncMergedCourses,
        DEFAULT_THUMBNAIL_FALLBACK: DEFAULT_THUMBNAIL_FALLBACK,
        DEFAULT_SITE_SETTINGS: DEFAULT_SITE_SETTINGS
    };

    var PERSONAL_COURSES_KEY = "fch_personal_courses";

    function loadPersonalCourses() {
        try {
            var list = JSON.parse(localStorage.getItem(PERSONAL_COURSES_KEY));
            return Array.isArray(list) ? list : [];
        } catch (e) {
            return [];
        }
    }

    function savePersonalCourses(list) {
        try {
            localStorage.setItem(PERSONAL_COURSES_KEY, JSON.stringify(list));
        } catch (e) {}
    }

    function initPersonalPlayerSection(options) {
        var opts = options || {};
        var onCountChange = typeof opts.onCountChange === "function" ? opts.onCountChange : null;
        var addBtn = document.getElementById("ppAddCourseBtn");
        var form = document.getElementById("ppCourseForm");
        var formTitle = document.getElementById("ppFormTitle");
        var editIdInput = document.getElementById("ppEditId");
        var nameInput = document.getElementById("ppCourseName");
        var urlInput = document.getElementById("ppCourseUrl");
        var urlBadge = document.getElementById("ppUrlBadge");
        var customThumbInput = document.getElementById("ppCustomThumbUrl");
        var customFileInput = document.getElementById("ppCustomThumbFile");
        var previewImg = document.getElementById("ppThumbPreview");
        var formError = document.getElementById("ppFormError");
        var cancelBtn = document.getElementById("ppCancelBtn");
        var ppGrid = document.getElementById("personalCourseGrid");

        if (!form || !ppGrid) return;
        if (form.dataset.ppInitialized === "true") {
            if (typeof form._renderPersonalCards === "function") form._renderPersonalCards();
            return;
        }
        form.dataset.ppInitialized = "true";

        var detectedAutoThumb = "";
        var detectToken = 0;

        function setPreviewSrc(src, vid) {
            if (!previewImg) return;
            previewImg.removeAttribute("data-fb-step");
            previewImg.setAttribute("data-yt-vid", vid || "");
            previewImg.onerror = function () {
                handleThumbnailError(previewImg);
            };
            previewImg.src = src || DEFAULT_THUMBNAIL_FALLBACK;
        }

        function updateThumbnailDetection() {
            var urlVal = urlInput ? urlInput.value.trim() : "";
            var customVal = customThumbInput ? customThumbInput.value.trim() : "";
            var parsed = parseYouTubeUrl(urlVal);

            if (urlBadge) {
                if (parsed.playlistId) {
                    urlBadge.textContent = "Detected Playlist ID: " + parsed.playlistId;
                    urlBadge.className = "pp-detect-badge is-valid";
                } else if (parsed.videoId) {
                    urlBadge.textContent = "Detected Video ID: " + parsed.videoId;
                    urlBadge.className = "pp-detect-badge is-valid";
                } else if (urlVal.length > 0) {
                    urlBadge.textContent = "Please enter a valid YouTube playlist or video URL";
                    urlBadge.className = "pp-detect-badge is-invalid";
                } else {
                    urlBadge.textContent = "Paste a YouTube playlist or video URL";
                    urlBadge.className = "pp-detect-badge";
                }
            }

            if (customVal) {
                setPreviewSrc(customVal, parsed.videoId || "");
                return;
            }

            if (parsed.videoId) {
                detectedAutoThumb = getYouTubeThumbnailUrl(parsed.videoId, "hqdefault");
                setPreviewSrc(detectedAutoThumb, parsed.videoId);
                return;
            }

            if (parsed.playlistId) {
                var myToken = ++detectToken;
                setPreviewSrc(DEFAULT_THUMBNAIL_FALLBACK, "");
                fetch("https://noembed.com/embed?url=" + encodeURIComponent(urlVal))
                    .then(function (res) { return res.ok ? res.json() : null; })
                    .then(function (data) {
                        if (myToken !== detectToken) return;
                        if (data && !data.error && data.thumbnail_url) {
                            detectedAutoThumb = data.thumbnail_url;
                            if (!customThumbInput || !customThumbInput.value.trim()) {
                                setPreviewSrc(detectedAutoThumb, "");
                            }
                        } else {
                            detectedAutoThumb = "";
                        }
                    })
                    .catch(function () {
                        if (myToken === detectToken) detectedAutoThumb = "";
                    });
                return;
            }

            detectedAutoThumb = "";
            setPreviewSrc(DEFAULT_THUMBNAIL_FALLBACK, "");
        }

        function openForm(course) {
            if (formError) formError.style.display = "none";
            if (course) {
                if (formTitle) formTitle.textContent = "Edit Personal Course";
                if (editIdInput) editIdInput.value = course.id;
                if (nameInput) nameInput.value = course.name || "";
                if (urlInput) urlInput.value = course.link || "";
                if (customThumbInput) customThumbInput.value = course.customThumbnail || "";
                detectedAutoThumb = course.autoThumbnail || "";
            } else {
                if (formTitle) formTitle.textContent = "Add New Personal Course";
                if (editIdInput) editIdInput.value = "";
                form.reset();
                detectedAutoThumb = "";
            }
            form.style.display = "block";
            updateThumbnailDetection();
            if (nameInput) nameInput.focus();
        }

        function closeForm() {
            form.style.display = "none";
            form.reset();
            if (editIdInput) editIdInput.value = "";
            if (formError) formError.style.display = "none";
        }

        function renderPersonalCards() {
            var list = loadPersonalCourses();
            ppGrid.innerHTML = "";
            if (onCountChange) onCountChange(list.length);

            if (list.length === 0) {
                ppGrid.innerHTML = '<p class="pp-empty-msg">No personal courses added yet. Click "Add Personal Course" to build your personal playlist.</p>';
                return;
            }

            list.forEach(function (course) {
                var thumb = course.customThumbnail || course.autoThumbnail || resolveCourseThumbnail(course);
                var playerHref = "course-player.html?personal=" + encodeURIComponent(course.id);
                var card = document.createElement("div");
                card.className = "pp-card";
                card.setAttribute("data-personal-id", course.id);
                card.innerHTML =
                    '<a href="' + playerHref + '" class="pp-card-thumb-wrap" aria-label="Play ' + String(course.name || "").replace(/"/g, "&quot;") + '">' +
                        '<img src="' + thumb + '" alt="" loading="lazy" onerror="FreeCourseYouTube.handleThumbnailError(this)"/>' +
                    '</a>' +
                    '<div class="pp-card-body">' +
                        '<h3><a href="' + playerHref + '" class="pp-card-title-link"></a></h3>' +
                        '<div class="pp-card-actions">' +
                            '<a href="' + playerHref + '" class="pp-play-btn">' +
                                '<i class="fas fa-play"></i> Play Course' +
                            '</a>' +
                            '<button type="button" class="pp-icon-btn" data-pp-edit="' + course.id + '" title="Edit Course" aria-label="Edit Course">' +
                                '<i class="fas fa-edit"></i>' +
                            '</button>' +
                            '<button type="button" class="pp-icon-btn danger" data-pp-del="' + course.id + '" title="Delete Course" aria-label="Delete Course">' +
                                '<i class="fas fa-trash"></i>' +
                            '</button>' +
                        '</div>' +
                    '</div>';
                var imgEl = card.querySelector(".pp-card-thumb-wrap img");
                if (imgEl) imgEl.alt = course.name || "Personal Course";
                var titleLink = card.querySelector(".pp-card-title-link");
                if (titleLink) titleLink.textContent = course.name || "";
                ppGrid.appendChild(card);
            });

            ppGrid.querySelectorAll("[data-pp-edit]").forEach(function (btn) {
                btn.addEventListener("click", function (e) {
                    e.stopPropagation();
                    var id = btn.getAttribute("data-pp-edit");
                    var target = loadPersonalCourses().find(function (c) { return c.id === id; });
                    if (target) openForm(target);
                });
            });

            ppGrid.querySelectorAll("[data-pp-del]").forEach(function (btn) {
                btn.addEventListener("click", function (e) {
                    e.stopPropagation();
                    var id = btn.getAttribute("data-pp-del");
                    if (confirm("Delete this personal course?")) {
                        var next = loadPersonalCourses().filter(function (c) { return c.id !== id; });
                        savePersonalCourses(next);
                        renderPersonalCards();
                    }
                });
            });
        }

        form._renderPersonalCards = renderPersonalCards;

        if (addBtn) addBtn.addEventListener("click", function () { openForm(null); });
        if (cancelBtn) cancelBtn.addEventListener("click", closeForm);
        if (urlInput) urlInput.addEventListener("input", updateThumbnailDetection);
        if (customThumbInput) customThumbInput.addEventListener("input", updateThumbnailDetection);

        if (customFileInput) {
            customFileInput.addEventListener("change", function (e) {
                var file = e.target.files && e.target.files[0];
                if (!file) return;
                var reader = new FileReader();
                reader.onload = function (ev) {
                    if (customThumbInput && ev.target && ev.target.result) {
                        customThumbInput.value = ev.target.result;
                        updateThumbnailDetection();
                    }
                };
                reader.readAsDataURL(file);
            });
        }

        form.addEventListener("submit", function (e) {
            e.preventDefault();
            var nameVal = nameInput ? nameInput.value.trim() : "";
            var urlVal = urlInput ? urlInput.value.trim() : "";
            var customVal = customThumbInput ? customThumbInput.value.trim() : "";
            var parsed = parseYouTubeUrl(urlVal);

            if (!nameVal || !parsed.isYouTube) {
                if (formError) {
                    formError.textContent = "Please enter a Course Name and a valid YouTube Playlist or Video URL.";
                    formError.style.display = "block";
                }
                return;
            }

            if (formError) formError.style.display = "none";

            var autoThumb = parsed.videoId
                ? getYouTubeThumbnailUrl(parsed.videoId, "hqdefault")
                : (detectedAutoThumb || DEFAULT_THUMBNAIL_FALLBACK);

            var list = loadPersonalCourses();
            var editId = editIdInput ? editIdInput.value.trim() : "";

            if (editId) {
                var idx = list.findIndex(function (c) { return c.id === editId; });
                if (idx > -1) {
                    list[idx] = Object.assign({}, list[idx], {
                        name: nameVal,
                        link: urlVal,
                        playlistId: parsed.playlistId || "",
                        youtubeVideoId: parsed.videoId || "",
                        autoThumbnail: autoThumb,
                        customThumbnail: customVal
                    });
                }
            } else {
                list.unshift({
                    id: "pp-" + Date.now(),
                    name: nameVal,
                    category: "Personal Player",
                    desc: "Personal YouTube Course",
                    link: urlVal,
                    playlistId: parsed.playlistId || "",
                    youtubeVideoId: parsed.videoId || "",
                    autoThumbnail: autoThumb,
                    customThumbnail: customVal
                });
            }

            savePersonalCourses(list);
            closeForm();
            renderPersonalCards();
        });

        renderPersonalCards();
    }

    global.FreeCoursePersonalPlayer = {
        PERSONAL_COURSES_KEY: PERSONAL_COURSES_KEY,
        loadPersonalCourses: loadPersonalCourses,
        savePersonalCourses: savePersonalCourses,
        initPersonalPlayerSection: initPersonalPlayerSection
    };
})(window);
