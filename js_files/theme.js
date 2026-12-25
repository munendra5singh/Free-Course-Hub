// 1. THEME ENGINE
function syncThemeIcons(isDark) {
    document.querySelectorAll(".theme-toggle-btn i, .drawer-links button i").forEach(icon => {
        icon.className = isDark ? "fas fa-sun" : "fas fa-moon";
    });
}

function toggleTheme() {
    const isDark = document.body.classList.toggle("dark-mode");
    try { localStorage.setItem("siteTheme", isDark ? "dark" : "light"); } catch (e) {}
    syncThemeIcons(isDark);
}

function initThemeSync() {
    let saved = "light";
    try { saved = localStorage.getItem("siteTheme") || "light"; } catch (e) {}
    const isDark = saved === "dark";
    if (isDark) {
        document.body.classList.add("dark-mode");
    }
    syncThemeIcons(isDark);
}

// 2. FAVORITES & SHARE ENGINE
function safeGetFavoritesList() {
    try {
        const parsed = JSON.parse(localStorage.getItem("favorites"));
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function toggleFavorite(event, courseId) {
    event.preventDefault();
    event.stopPropagation();
    let favs = safeGetFavoritesList();
    const icon = event.currentTarget.querySelector("i");
    const index = favs.indexOf(courseId);
    
    let isAdded = false;
    if (index > -1) {
        favs.splice(index, 1);
    } else {
        favs.push(courseId);
        isAdded = true;
    }
    
    try { localStorage.setItem("favorites", JSON.stringify(favs)); } catch (e) {}
    if (icon) {
        icon.className = isAdded ? "fas fa-heart" : "far fa-heart";
    }
    if (window.FCHAnalytics) {
        window.FCHAnalytics.track("course_favorite", {
            course_id: String(courseId),
            action: isAdded ? "add" : "remove"
        }, String(courseId) + ":" + isAdded);
    }
}

function shareCourse(event, courseId, name) {
    event.preventDefault();
    event.stopPropagation();

    if (window.FCHAnalytics) {
        window.FCHAnalytics.track("course_share", {
            content_type: "course",
            item_id: String(courseId || name || ""),
            item_name: String(name || "")
        }, String(courseId || name));
    }
    
    const shareUrl = `${window.location.origin}/share.html?id=${encodeURIComponent(courseId)}`;
    
    if (navigator.share) {
        navigator.share({
            title: name,
            text: "Check out this amazing free course!",
            url: shareUrl
        }).catch(() => {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareUrl).then(() => {
            alert("Link copied! Now sharing with a rich preview.");
        }).catch(() => {
            alert("Course Link: " + shareUrl);
        });
    } else {
        alert("Course Link: " + shareUrl);
    }
}
function escapeThemeHtml(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// 3. MASTER RENDERER (IQ 1000 सुधार: अब यह रेंडर होने के बाद True रिटर्न करता है)
function renderCourses(containerId, filterCategory = null) {
    const container = document.getElementById(containerId);
    if (!container) return false;

    const favs = JSON.parse(localStorage.getItem("favorites")) || [];
    const data = filterCategory 
        ? allCoursesMasterData.filter(c => (Array.isArray(c.category) ? c.category.includes(filterCategory) : c.category === filterCategory))
        : allCoursesMasterData;

    const playerPath = window.location.pathname.includes("/sections/")
        ? "course-player.html"
        : "sections/course-player.html";

    container.innerHTML = data.map(course => {
        const linkAttrs = (typeof FreeCourseYouTube !== 'undefined')
            ? FreeCourseYouTube.getCourseLinkAttrs(course, playerPath)
            : `href="${course.link}" target="_blank" rel="noopener noreferrer"`;
        const imgAttrs = (typeof FreeCourseYouTube !== 'undefined')
            ? FreeCourseYouTube.getCourseImageAttrs(course)
            : `src="${course.img}"`;
        const safeId = escapeThemeHtml(course.id);
        const safeName = escapeThemeHtml(course.name);
        const safeDesc = escapeThemeHtml(course.desc);
        return `
        <div class="course-card" data-id="${safeId}" style="position: relative; transition: all 0.4s ease;">
            <div style="position: absolute; top: 10px; right: 10px; display: flex; gap: 5px; z-index: 10;">
                <button class="fav-btn" onclick="toggleFavorite(event, '${safeId}')" style="background: rgba(255,255,255,0.8); border: none; border-radius: 50%; width: 35px; height: 35px; cursor: pointer;">
                    <i class="${favs.includes(course.id) ? 'fas' : 'far'} fa-heart" style="color: #ef4444;"></i>
                </button>
                <button class="share-btn" onclick="shareCourse(event, '${safeId}', '${safeName}')" style="background: rgba(255,255,255,0.8); border: none; border-radius: 50%; width: 35px; height: 35px; cursor: pointer;">
                    <i class="fas fa-share-alt" style="color: #3b82f6;"></i>
                </button>
            </div>
            <img ${imgAttrs} alt="${safeName}" style="width: 100%; height: 180px; object-fit: cover;">
            <div style="padding: 15px;">
                <h3>${safeName}</h3>
                <p>${safeDesc}</p>
                <a ${linkAttrs} class="course-btn">Start Learning</a>
            </div>
        </div>
    `;
    }).join('');
    
    return true; // रेंडरिंग सफल रही
}

// 4. SCROLL, DEEP LINKING & AUTO-OPEN LOGIC
let lastScroll = 0;
window.addEventListener('scroll', () => {
    const navbar = document.querySelector('.navbar');
    const bottomNav = document.getElementById('mobileBottomNav');
    const currentScroll = window.scrollY || window.pageYOffset || document.documentElement.scrollTop;
    
    if (currentScroll <= 0) {
        if (navbar) navbar.style.top = "0";
        if (bottomNav) bottomNav.classList.remove("nav-hidden");
        lastScroll = 0;
        return;
    }
    
    if (currentScroll > lastScroll && currentScroll > 70) {
        if (navbar) navbar.style.top = `-${navbar.offsetHeight}px`;
        if (bottomNav) bottomNav.classList.add("nav-hidden");
    } else if (currentScroll < lastScroll) {
        if (navbar) navbar.style.top = "0";
        if (bottomNav) bottomNav.classList.remove("nav-hidden");
    }
    lastScroll = currentScroll;
}, { passive: true });

// सहायक फंक्शन: सुनिश्चित करता है कि इमेजेस लोड हो चुकी हैं ताकि स्क्रॉल पोजीशन न बिगड़े
function mainScrollAndHighlight(courseId, shouldOpen) {
    const element = document.querySelector(`[data-id="${courseId}"]`);
    if (!element) {
        if (!mainScrollAndHighlight._retried) {
            mainScrollAndHighlight._retried = true;
            setTimeout(() => mainScrollAndHighlight(courseId, shouldOpen), 700);
        }
        return;
    }

    // 1. स्मूथ स्क्रॉल (कार्ड को स्क्रीन के बीच में लाएगा)
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // 2. बुलेटप्रूफ हाईलाइट और ज़ूम (cssText + !important का उपयोग ताकि CSS इसे रोक न पाए)
    // ज़ूम को 1.02 से बढ़ाकर 1.07 कर दिया है ताकि बड़ा होना साफ-साफ दिखाई दे!
    element.style.cssText += `
        outline: 4px solid #3b82f6 !important;
        outline-offset: 4px !important;
        transform: scale(1.07) !important;
        box-shadow: 0 12px 30px rgba(59, 130, 246, 0.6) !important;
        z-index: 99 !important;
        transition: transform 0.3s ease, outline 0.3s ease !important;
    `;

    // 3. 3 सेकंड बाद हाईलाइट को धीरे से हटाना
    setTimeout(() => { 
        element.style.outline = "";
        element.style.outlineOffset = "";
        element.style.transform = "";
        element.style.boxShadow = "";
        element.style.zIndex = "";
    }, 3000);

    // 4. फिक्स: ऑटो-ओपन लॉजिक को पूरी तरह हटा दिया गया है। 
    // अब यूज़र इसी पेज पर रहेगा, जब वह खुद "Start Learning" बटन दबाएगा, तभी कोर्स खुलेगा!
}

document.addEventListener("DOMContentLoaded", () => {
    initThemeSync();
    
    const container = document.getElementById("allCourseGrid");
    if (container) {
        const isRendered = renderCourses("allCourseGrid");
        
        if (isRendered) {
            const params = new URLSearchParams(window.location.search);
            const courseId = params.get('course');
            const shouldOpen = params.get('open');
            
            if (courseId) {
                const targetCard = document.querySelector(`[data-id="${courseId}"]`);
                if (targetCard) {
                    const img = targetCard.querySelector('img');
                    
                    // अगर इमेज पहले से ही कैश्ड (Cached) या लोड हो चुकी है
                    if (img && img.complete) {
                        mainScrollAndHighlight(courseId, shouldOpen);
                    } else if (img) {
                        // इमेज लोड होने का इंतज़ार करें, ताकि लेआउट शिफ्ट न हो
                        img.addEventListener('load', () => {
                            mainScrollAndHighlight(courseId, shouldOpen);
                        });
                        img.addEventListener('error', () => {
                            // इमेज फ़ेल होने पर भी स्क्रॉल काम करना चाहिए
                            mainScrollAndHighlight(courseId, shouldOpen);
                        });
                    } else {
                        mainScrollAndHighlight(courseId, shouldOpen);
                    }
                }
            }
        }
    }
});
