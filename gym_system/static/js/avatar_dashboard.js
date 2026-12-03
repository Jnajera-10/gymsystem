/* 🧍 Personaje 3D en el dashboard — Body-Fit
 * Saluda al iniciar sesión, mira hacia el puntero y reacciona al hacer clic.
 *
 * Carga diferida: Three.js y el motor SOLO se descargan si el personaje se va a ver
 * (pantalla ≥ 768 px, que es cuando el CSS lo muestra) y está cerca del área visible.
 * En el celular no se descarga nada.
 */
(function () {
    'use strict';

    var wrap = document.getElementById('bf-avatar-wrap');
    if (!wrap || !window.BF_AVATAR_CFG || !window.BFAvatarLoader) { return; }
    if (wrap.dataset.ready) { return; }          // evita iniciar dos veces

    var stage  = document.getElementById('bf-avatar-stage');
    var bubble = document.getElementById('bf-avatar-bubble');
    var name   = wrap.dataset.name || '';
    var saved  = wrap.dataset.saved === '1';
    var greet  = wrap.dataset.greet === '1';

    var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var wide = window.matchMedia ? window.matchMedia('(min-width: 768px)') : { matches: true };

    var avatar = null, started = false, timers = [], lifeTimer = null, bubbleTimer = null;

    /* ── Arranque diferido ────────────────────────────────────────── */
    function maybeStart() {
        if (started || !wide.matches) { return; }
        if (!('IntersectionObserver' in window)) { return start(); }
        var io = new IntersectionObserver(function (en) {
            if (en[0].isIntersecting) { io.disconnect(); start(); }
        }, { rootMargin: '200px' });
        io.observe(wrap);
    }

    function start() {
        if (started) { return; }
        started = true;
        wrap.dataset.ready = '1';
        window.BFAvatarLoader.ensure().then(function (BF) {
            avatar = BF.create(stage, window.BF_AVATAR_CFG, {
                platform: 'shadow',
                seasonalHat: true,                 // en Navidad se pone el gorro de Papá Noel
                reducedMotion: calm,
                label: 'Tu personaje de Body-Fit',
                onClick: function () { react(); }
            });
            if (!avatar) { wrap.style.display = 'none'; return; }
            intro();
        }).catch(function (err) {
            if (window.console) { console.error('[Personaje 3D]', err); }   // deja rastro para diagnosticar
            wrap.style.display = 'none';           // sin WebGL o sin red: el dashboard queda igual
        });
    }

    /* ── Globo de texto ───────────────────────────────────────────── */
    function say(text, ms) {
        if (!bubble) { return; }
        bubble.textContent = text;
        bubble.classList.add('show');
        clearTimeout(bubbleTimer);
        bubbleTimer = setTimeout(function () { bubble.classList.remove('show'); }, ms || 5000);
    }

    function timeGreeting() {
        var hr = new Date().getHours();
        if (hr < 12) { return 'Buenos días'; }
        if (hr < 19) { return 'Buenas tardes'; }
        return 'Buenas noches';
    }

    var PHRASES = [
        '¡Vamos con toda la energía! 💪',
        'Una sonrisa vende más que un descuento 😄',
        'Revisa las membresías por vencer 📋',
        '¡Hoy se rompen récords! 🏋️',
        'Recuerda registrar cada pago 🧾',
        'Hidrátate, campeón 💧',
        'Un cliente feliz regresa mañana 🙌'
    ];
    var lastPhrase = -1;
    function react() {
        if (!avatar) { return; }
        var acts = ['wave', 'flex', 'jump', 'spin'];
        avatar.play(acts[Math.floor(Math.random() * acts.length)]);
        var i;
        do { i = Math.floor(Math.random() * PHRASES.length); } while (i === lastPhrase);
        lastPhrase = i;
        say(PHRASES[i], 4200);
    }

    function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

    /* ── Saludo al iniciar sesión + vida propia ───────────────────── */
    function intro() {
        if (greet) {
            later(function () {
                if (!calm) { avatar.play('wave'); }
                say(timeGreeting() + (name ? ', ' + name : '') + '! 👋 Que tengas un gran turno.', 6000);
            }, 700);
            if (!saved) {
                later(function () {
                    say('Aún no has diseñado tu personaje. ¡Crea el tuyo con el botón de abajo! 🎨', 6500);
                }, 7200);
            }
        }
        // de vez en cuando saluda o hace fuerza (no con movimiento reducido)
        if (!calm) {
            lifeTimer = setInterval(function () {
                if (document.hidden || !avatar) { return; }
                avatar.play(Math.random() < 0.6 ? 'wave' : 'flex');
            }, 45000);
        }
    }

    /* ── Limpieza al salir de la página (libera WebGL) ────────────── */
    window.addEventListener('pagehide', function () {
        timers.forEach(clearTimeout);
        clearInterval(lifeTimer);
        clearTimeout(bubbleTimer);
        if (avatar) { avatar.dispose(); avatar = null; }
    });

    /* ── Si la ventana se ensancha después (p. ej. girar la tablet) ── */
    if (!wide.matches && wide.addEventListener) { wide.addEventListener('change', maybeStart); }
    maybeStart();
})();
