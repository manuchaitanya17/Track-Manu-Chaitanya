document.addEventListener("DOMContentLoaded", function () {
  var navbar = document.querySelector("#pb-navbar");
  var navList = navbar && navbar.querySelector(".navbar-nav");
  var pathname = window.location.pathname || "";
  var pageName = pathname.split("/").pop() || "index.html";
  var isHomePage = pageName === "index.html";
  var isAcademicPage = pageName === "academic.html" || /^(?:firstSemester|secondSemester|seventhSemester|sixthSemester)/.test(pageName);

  function normalizeHref(link) {
    var href = (link.getAttribute("href") || "").trim();
    if (!href || href === "#") return null;
    return href;
  }

  function navigate(link) {
    var href = normalizeHref(link);
    if (!href) return;

    var destination;
    try {
      destination = new URL(href, window.location.href);
    } catch (error) {
      destination = null;
    }

    var isCurrentDocument = destination &&
      destination.origin === window.location.origin &&
      destination.pathname === window.location.pathname;

    if ((href.charAt(0) === "#" || isCurrentDocument) && destination && destination.hash) {
      var target = document.querySelector(destination.hash);
      if (target) {
        target.scrollIntoView({ behavior: "smooth", block: "start" });
        window.history.replaceState(null, "", destination.hash);
      } else {
        window.location.hash = destination.hash;
      }
      return;
    }

    window.location.assign(href);
  }

  function createPrimaryNavigation() {
    if (!navList) return;

    var existingBack = Array.prototype.find.call(navList.querySelectorAll("a.nav-link"), function (link) {
      return link.textContent.trim() === "Back";
    });
    var backHref = existingBack ? normalizeHref(existingBack) : "index.html#section-home";
    var trackHref = "trackmanu.html#overview";
    var items = [
      { label: "Home", href: "index.html#section-home", key: "home" },
      { label: "Bennett University", href: "academic.html", key: "timeline" },
      { label: "Crowe Horwath", href: "experince.html", key: "crowe" },
      { label: "Task", href: "tasks.html", key: "tasks" },
      { label: "Epics", href: "epics.html", key: "epics" },
      { label: "Track", href: trackHref, key: "track" },
      { label: "Calendar", href: "calendar.html", key: "calendar" }
    ];

    if (!isHomePage) {
      items.unshift({ label: "Back", href: backHref || "index.html#section-home", key: "back" });
    }

    navList.innerHTML = items.map(function (item) {
      var isCurrent = (item.key === "home" && isHomePage && (!window.location.hash || window.location.hash === "#section-home")) ||
        (item.key === "tasks" && pageName === "tasks.html") ||
        (item.key === "epics" && pageName === "epics.html") ||
        (item.key === "calendar" && pageName === "calendar.html") ||
        (item.key === "crowe" && (pageName === "experince.html" || pageName === "crw-ii.html" || pageName.indexOf("experience-") === 0)) ||
        (item.key === "track" && pageName === "trackmanu.html") ||
        (item.key === "timeline" && isAcademicPage);
      return [
        '<li class="nav-item', isCurrent ? ' active' : '', '" data-site-nav="', item.key, '">',
          '<a class="nav-link', isCurrent ? ' active' : '', '" href="', item.href, '"',
            isCurrent ? ' aria-current="page"' : '', '>', item.label, '</a>',
        '</li>'
      ].join("");
    }).join("");

    navList.setAttribute("aria-label", "Primary navigation");

    if (window.jQuery && typeof window.jQuery.fn.scrollspy === "function") {
      window.jQuery("body").scrollspy("refresh");
    }
  }

  function createSiteFooter() {
    var footer = document.querySelector("footer.site-footer");

    if (!footer) {
      footer = document.createElement("footer");
      var firstBodyScript = Array.prototype.find.call(document.body.children, function (child) {
        return child.tagName === "SCRIPT";
      });
      document.body.insertBefore(footer, firstBodyScript || null);
    }

    footer.className = "site-footer";
    footer.setAttribute("data-site-footer", "");
    footer.innerHTML = [
      '<div class="container">',
        '<div class="row mb-5">',
          '<p class="col-12 text-center">',
            'Copyright &copy; ', new Date().getFullYear(), ' All rights reserved | This website is made with ',
            '<i class="icon-heart text-danger" aria-hidden="true"></i> by ',
            '<a href="" target="_blank" class="text-primary">Manu Chaitanya</a>',
          '</p>',
        '</div>',
        '<div class="row mb-5">',
          '<div class="col-md-12 text-center">',
            '<p>',
              '<a href="https://www.facebook.com/m14chaitanya" class="social-item"><span class="icon-facebook2"></span></a>',
              '<a href="#" class="social-item"><span class="icon-twitter"></span></a>',
              '<a href="https://www.instagram.com/m17chaitanya/" class="social-item"><span class="icon-instagram2"></span></a>',
              '<a href="https://www.linkedin.com/in/manuchaitanya/" class="social-item"><span class="icon-linkedin2"></span></a>',
            '</p>',
          '</div>',
        '</div>',
      '</div>'
    ].join("");
  }

  createPrimaryNavigation();
  createSiteFooter();

  /* Legacy pages attach a one-page scroll handler to every navbar link and
     cancel navigation even when the href targets another HTML file. Handle
     the primary navigation during capture so those obsolete handlers never
     receive these clicks. Modified clicks retain normal browser behaviour. */
  if (navList) {
    navList.addEventListener("click", function (event) {
      var link = event.target.closest && event.target.closest("a.nav-link");
      if (!link || !navList.contains(link)) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.target && link.target !== "_self") return;

      event.preventDefault();
      event.stopImmediatePropagation();
      navigate(link);
    }, true);
  }
});
