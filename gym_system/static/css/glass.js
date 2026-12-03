/* 💧 Liquid Glass — comportamiento mínimo (solo visual).
   1) Altura real de la navbar  -> --nav-h (para el sidebar fijo)
   2) Brillo que sigue al puntero en cards y botones (--mx / --my)
   3) Marca como activo el enlace del sidebar de la página actual
   4) Interruptor claro/oscuro (se guarda en localStorage)
   Si este archivo no carga, todo sigue funcionando (solo se pierde el detalle). */
(function () {
    'use strict';

    var root = document.documentElement;

    /* 1 ── altura de la navbar ─────────────────────────────────────── */
    function setNavHeight() {
        var nav = document.querySelector('.navbar');
        if (nav) root.style.setProperty('--nav-h', nav.offsetHeight + 'px');
    }
    setNavHeight();
    window.addEventListener('resize', setNavHeight, { passive: true });
    window.addEventListener('load', setNavHeight);
    if (window.ResizeObserver) {
        var navEl = document.querySelector('.navbar');
        if (navEl) new ResizeObserver(setNavHeight).observe(navEl);
    }

    /* 2 ── reflejo que sigue al puntero ────────────────────────────── */
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var fine   = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    if (!reduce && fine) {
        var SELECTOR = '.card, .btn, .quick-btn';
        var ticking = false, lastEvt = null;

        document.addEventListener('pointermove', function (e) {
            lastEvt = e;
            if (ticking) return;
            ticking = true;
            requestAnimationFrame(function () {
                ticking = false;
                var target = lastEvt.target && lastEvt.target.closest
                    ? lastEvt.target.closest(SELECTOR) : null;
                if (!target) return;
                var r = target.getBoundingClientRect();
                target.style.setProperty('--mx', (lastEvt.clientX - r.left) + 'px');
                target.style.setProperty('--my', (lastEvt.clientY - r.top) + 'px');
            });
        }, { passive: true });
    }

    /* 3 ── enlace activo en el sidebar ─────────────────────────────── */
    var links = document.querySelectorAll('#mainSidebar .nav-link[href]');
    if (links.length && !document.querySelector('#mainSidebar .nav-link.active')) {
        var path = location.pathname.replace(/\/+$/, '') || '/';
        var best = null, bestLen = -1;
        links.forEach(function (a) {
            var href;
            try { href = new URL(a.getAttribute('href'), location.origin).pathname; }
            catch (_) { return; }
            href = href.replace(/\/+$/, '') || '/';
            var match = href === '/' ? path === '/' : (path === href || path.indexOf(href + '/') === 0);
            if (match && href.length > bestLen) { best = a; bestLen = href.length; }
        });
        if (best) best.classList.add('active');
    }

    /* 4 ── interruptor claro / oscuro ──────────────────────────────── */
    var toggle = document.getElementById('themeToggle');
    function paintToggle() {
        if (!toggle) return;
        var dark = root.getAttribute('data-bs-theme') === 'dark';
        var i = toggle.querySelector('i');
        if (i) i.className = dark ? 'fas fa-sun' : 'fas fa-moon';
        toggle.title = dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
    }
    if (toggle) {
        paintToggle();
        toggle.addEventListener('click', function () {
            var next = root.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
            root.setAttribute('data-bs-theme', next);
            try { localStorage.setItem('bf-theme', next); } catch (_) {}
            paintToggle();
        });
    }
})();
