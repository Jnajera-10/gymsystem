/* 🎄 Tema Navidad — Body-Fit
 *
 *  - Se activa solo en temporada (15-nov-2026 → 7-ene-2027); después desaparece solo.
 *  - El botón 🎄 del navbar lo activa/desactiva y recuerda la elección.
 *  - Para quitarlo definitivamente: borra las 2 líneas que lo cargan en
 *    base.html / login.html / welcome.html, el botón #xmToggle del navbar
 *    y los include de _xm_hat.html.
 */
(function () {
    'use strict';

    // Temporada (hora Colombia, UTC-5)
    var START = new Date('2026-11-15T05:00:00Z');
    var END   = new Date('2027-01-08T05:00:00Z');
    var now   = new Date();
    if (now < START || now >= END) { return; }

    var KEY  = 'bf-navidad';
    var root = document.documentElement;

    function isOn() {
        try { return localStorage.getItem(KEY) !== 'off'; } catch (e) { return true; }
    }
    function savePref(on) {
        try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) {}
    }

    // Se aplica en <head> para evitar el "parpadeo" del tema al cargar
    if (isOn()) { root.classList.add('xm'); }

    /* ── SVGs ───────────────────────────────────────────────────── */
    var SLEIGH = '<svg viewBox="0 0 260 90" width="%W%" xmlns="http://www.w3.org/2000/svg">' +
        '<g fill="#3b0f0f" stroke="#f5c542" stroke-width="1.3" stroke-linejoin="round" stroke-linecap="round">' +
        '<path d="M18 40 C24 34 34 34 40 38 L52 38 C56 38 58 40 58 43 L56 52 L52 52 L52 46 L44 46 L42 58 L37 58 L38 46 L26 46 L22 58 L17 58 L19 46 C14 46 12 42 14 38 Z"/>' +
        '<path d="M58 40 C62 36 64 32 63 27 L67 27 C68 32 66 38 62 43 Z"/>' +
        '<path d="M62 27 L56 18 M62 27 L68 17 M60 22 L54 21 M65 21 L71 20" fill="none"/>' +
        '<circle cx="66" cy="28" r="2.2" fill="#e53935" stroke="none"/>' +
        '<path d="M78 42 C84 36 94 36 100 40 L110 40 C114 40 116 42 116 45 L114 54 L110 54 L110 48 L102 48 L100 60 L95 60 L96 48 L86 48 L82 60 L77 60 L79 48 C74 48 72 44 74 40 Z"/>' +
        '<path d="M116 42 C120 38 122 34 121 29 L125 29 C126 34 124 40 120 45 Z"/>' +
        '<path d="M120 29 L114 20 M120 29 L126 19 M118 24 L112 23 M123 23 L129 22" fill="none"/>' +
        '<path d="M110 44 C130 46 138 46 150 46" fill="none" stroke-width="1.1"/>' +
        '<path d="M146 48 L146 30 C146 26 150 24 154 24 L214 24 C220 24 224 28 224 34 C224 40 220 44 212 46 L212 52 L146 52 Z" fill="#c62828"/>' +
        '<path d="M138 62 C146 62 150 58 154 58 L222 58 C232 58 236 50 232 42 L228 44 C230 50 226 54 220 54 L156 54 C150 54 146 58 138 58 Z" fill="#f5c542" stroke="#a87a00"/>' +
        '<path d="M160 54 L160 58 M182 54 L182 58 M204 54 L204 58" fill="none" stroke="#a87a00"/></g>' +
        '<circle cx="176" cy="14" r="9" fill="#ffd9b8" stroke="#3b0f0f" stroke-width="1"/>' +
        '<path d="M166 12 C166 2 186 2 186 12 Z" fill="#e53935" stroke="#8f1414" stroke-width="1"/>' +
        '<circle cx="186" cy="4" r="3" fill="#fff"/>' +
        '<path d="M168 16 C170 26 182 26 184 16 C180 18 172 18 168 16 Z" fill="#fff"/>' +
        '<rect x="166" y="22" width="20" height="10" fill="#e53935"/>' +
        '<path d="M192 26 C190 8 214 6 214 26 Z" fill="#8d5a2b" stroke="#3b0f0f" stroke-width="1"/>' +
        '<rect x="196" y="20" width="12" height="5" fill="#2e8b57"/></svg>';

    var SNOWMAN = '<svg viewBox="0 -4 60 94" xmlns="http://www.w3.org/2000/svg">' +
        '<circle cx="30" cy="68" r="20" fill="#fff" stroke="#bcd3e6" stroke-width="1.5"/>' +
        '<circle cx="30" cy="40" r="14" fill="#fff" stroke="#bcd3e6" stroke-width="1.5"/>' +
        '<circle cx="30" cy="19" r="10.5" fill="#fff" stroke="#bcd3e6" stroke-width="1.5"/>' +
        '<rect x="19" y="10" width="22" height="4" rx="2" fill="#222"/>' +
        '<rect x="23" y="-1" width="14" height="12" rx="2" fill="#222"/>' +
        '<rect x="23" y="6" width="14" height="3" fill="#c62828"/>' +
        '<circle cx="26" cy="17" r="1.4" fill="#222"/><circle cx="34" cy="17" r="1.4" fill="#222"/>' +
        '<path d="M30 20 L41 22.5 L30 24 Z" fill="#ff8a1f"/>' +
        '<path d="M24 24 Q30 29 36 24" fill="none" stroke="#222" stroke-width="1.1" stroke-linecap="round" stroke-dasharray="1.2 2.4"/>' +
        '<path d="M19 30 Q30 38 41 30 L42 36 Q30 44 18 36 Z" fill="#c62828"/>' +
        '<path d="M38 34 L42 46 L36 46 Z" fill="#c62828"/>' +
        '<circle cx="30" cy="52" r="1.7" fill="#222"/><circle cx="30" cy="62" r="1.7" fill="#222"/><circle cx="30" cy="72" r="1.7" fill="#222"/>' +
        '<path d="M17 44 L4 34 M8 37 L6 30 M8 37 L2 38" stroke="#6b4423" stroke-width="2" stroke-linecap="round" fill="none"/>' +
        '<path d="M43 44 L56 34 M52 37 L54 30 M52 37 L58 38" stroke="#6b4423" stroke-width="2" stroke-linecap="round" fill="none"/></svg>';

    /* ── Utilidades ─────────────────────────────────────────────── */
    function el(html) {
        var d = document.createElement('div');
        d.innerHTML = html;
        return d.firstChild;
    }

    // Guirnalda de luces: cuerda con "festones" y bombillos de colores que parpadean
    function lightsSVG(width) {
        var SW = 110, SAG = 11;                       // ancho de cada festón y caída (suave, no tapa el contenido)
        var swags = Math.ceil(width / SW);
        var path = 'M0 0', bulbs = '', n = 0;
        for (var s = 0; s < swags; s++) {
            var x0 = s * SW;
            path += ' Q' + (x0 + SW / 2) + ' ' + (SAG * 2) + ' ' + (x0 + SW) + ' 0';
            [0.2, 0.4, 0.6, 0.8].forEach(function (t) {
                var x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * (x0 + SW / 2) + t * t * (x0 + SW);
                var y = 2 * (1 - t) * t * (SAG * 2);
                bulbs += '<g class="xm-b c' + (n % 4) + '" style="animation-delay:-' + ((n * 0.37) % 3).toFixed(2) + 's"' +
                         ' transform="translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')">' +
                         '<rect x="-2" y="0" width="4" height="3.5" fill="#1d3b2a"/>' +
                         '<ellipse cx="0" cy="8" rx="3.6" ry="5.2" fill="currentColor"/></g>';
                n++;
            });
        }
        return '<svg class="xm-lights-svg" width="' + (swags * SW) + '" height="' + (SAG + 18) + '" ' +
               'xmlns="http://www.w3.org/2000/svg"><path d="' + path + '" fill="none" stroke="#1d3b2a" stroke-width="1.8"/>' +
               bulbs + '</svg>';
    }

    /* ── Construcción / limpieza ────────────────────────────────── */
    var resizeTimer = null;

    function placeLights() {
        var top = document.getElementById('xm-top');
        if (!top) { return; }
        var holder = top.querySelector('.xm-lights');
        if (!holder) { return; }
        var nav = document.querySelector('.navbar');
        holder.style.top = (nav ? nav.offsetHeight : 0) + 'px';
        holder.innerHTML = lightsSVG(window.innerWidth);
    }

    function build() {
        if (document.getElementById('xm-decor')) { return; }
        var standalone = !document.querySelector('.sidebar');   // login / bienvenida
        var small = window.innerWidth < 576;

        /* Capa fija: nieve, trineo, muñeco de nieve, estrellas */
        var decor = el('<div id="xm-decor" aria-hidden="true"></div>');

        if (standalone) {
            for (var st = 0; st < 22; st++) {
                var star = el('<span class="xm-star"></span>');
                star.style.left = (Math.random() * 100).toFixed(1) + 'vw';
                star.style.top  = (Math.random() * 60).toFixed(1) + 'vh';
                star.style.setProperty('--s', (2 + Math.random() * 3).toFixed(1) + 'px');
                star.style.animationDelay = (-Math.random() * 4).toFixed(2) + 's';
                decor.appendChild(star);
            }
            decor.appendChild(el('<div class="xm-moon"></div>'));
        }

        // Papá Noel cruzando el cielo
        var sl = el('<div class="xm-sleigh"><div class="xm-sleigh-in">' + SLEIGH.replace('%W%', small ? 120 : 170) + '</div></div>');
        sl.style.top = standalone ? '16vh' : '12vh';
        decor.appendChild(sl);

        // Nieve cayendo
        var flakes = small ? 22 : 46;
        for (var i = 0; i < flakes; i++) {
            var glyph = Math.random() < 0.3;
            var f = el('<span class="xm-flake' + (glyph ? ' g' : '') + '">' + (glyph ? '❄' : '') + '</span>');
            var size = glyph ? (10 + Math.random() * 10) : (3 + Math.random() * 5);
            f.style.setProperty('--x',     (Math.random() * 100).toFixed(1) + 'vw');
            f.style.setProperty('--s',     size.toFixed(1) + 'px');
            f.style.setProperty('--d',     (10 + Math.random() * 12).toFixed(1) + 's');
            f.style.setProperty('--delay', (-Math.random() * 22).toFixed(1) + 's');
            f.style.setProperty('--sway',  ((Math.random() * 120) - 60).toFixed(0) + 'px');
            decor.appendChild(f);
        }

        decor.appendChild(el('<div class="xm-snowman">' + SNOWMAN + '</div>'));
        if (standalone) { decor.appendChild(el('<div class="xm-hills"></div>')); }
        document.body.appendChild(decor);

        /* Capa que scrollea con la página: guirnalda de luces bajo el navbar */
        var topLayer = el('<div id="xm-top" aria-hidden="true"><div class="xm-lights"></div></div>');
        document.body.insertBefore(topLayer, document.body.firstChild);
        placeLights();
    }

    function destroy() {
        ['xm-decor', 'xm-top'].forEach(function (id) {
            var n = document.getElementById(id);
            if (n) { n.remove(); }
        });
    }

    function apply(on) {
        root.classList.toggle('xm', on);
        if (on) { build(); } else { destroy(); }
    }

    /* ── 🎁⭐ Lluvia de regalos y estrellas (al registrar un pago) ──── */
    var GIFTS = ['🎁', '⭐', '🎄', '❄️', '🔔', '🎅', '🎁', '⭐'];
    window.xmCelebrate = function () {
        if (!root.classList.contains('xm')) { return; }                      // tema apagado
        if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { return; }
        var box = el('<div class="xm-rain" aria-hidden="true"></div>');
        var n = window.innerWidth < 576 ? 22 : 40;
        for (var i = 0; i < n; i++) {
            var t = el('<span class="xm-gift">' + GIFTS[i % GIFTS.length] + '</span>');
            t.style.left = (Math.random() * 100).toFixed(1) + 'vw';
            t.style.fontSize = (18 + Math.random() * 20).toFixed(0) + 'px';
            t.style.animationDuration = (2.4 + Math.random() * 2).toFixed(2) + 's';
            t.style.animationDelay = (Math.random() * 1.1).toFixed(2) + 's';
            t.style.setProperty('--spin', ((Math.random() < .5 ? -1 : 1) * (120 + Math.random() * 300)).toFixed(0) + 'deg');
            box.appendChild(t);
        }
        document.body.appendChild(box);
        setTimeout(function () { box.remove(); }, 6000);
    };

    document.addEventListener('DOMContentLoaded', function () {
        var btn = document.getElementById('xmToggle');
        if (btn) {
            btn.classList.remove('d-none');          // el botón solo existe en temporada
            btn.addEventListener('click', function () {
                var on = !root.classList.contains('xm');
                savePref(on);
                apply(on);
            });
        }
        apply(isOn());
    });

    window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(placeLights, 200);
    });
})();
