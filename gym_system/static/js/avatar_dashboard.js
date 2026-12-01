/* 🧍 Personaje 3D en el dashboard — Body-Fit
 * Saluda al iniciar sesión, mira hacia el puntero y reacciona al hacer clic.
 */
(function () {
    'use strict';

    var wrap = document.getElementById('bf-avatar-wrap');
    if (!wrap || !window.BFAvatar || !window.BF_AVATAR_CFG) { return; }
    if (wrap.dataset.ready) { return; }          // evita iniciar dos veces
    wrap.dataset.ready = '1';

    var stage  = document.getElementById('bf-avatar-stage');
    var bubble = document.getElementById('bf-avatar-bubble');
    var name   = wrap.dataset.name || '';
    var saved  = wrap.dataset.saved === '1';
    var greet  = wrap.dataset.greet === '1';

    var avatar = BFAvatar.create(stage, window.BF_AVATAR_CFG, {
        platform: 'shadow',
        seasonalHat: true,                 // en Navidad se pone el gorro de Papá Noel
        onClick: function () { react(); }
    });
    if (!avatar) { wrap.style.display = 'none'; return; }   // sin WebGL: el dashboard queda igual

    /* ── Globo de texto ───────────────────────────────────────────── */
    var bubbleTimer = null;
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
        var acts = ['wave', 'flex', 'jump', 'spin'];
        avatar.play(acts[Math.floor(Math.random() * acts.length)]);
        var i;
        do { i = Math.floor(Math.random() * PHRASES.length); } while (i === lastPhrase);
        lastPhrase = i;
        say(PHRASES[i], 4200);
    }

    /* ── Saludo al iniciar sesión ─────────────────────────────────── */
    if (greet) {
        setTimeout(function () {
            avatar.play('wave');
            say(timeGreeting() + (name ? ', ' + name : '') + '! 👋 Que tengas un gran turno.', 6000);
        }, 700);
        if (!saved) {
            setTimeout(function () {
                say('Aún no has diseñado tu personaje. ¡Crea el tuyo con el botón de abajo! 🎨', 6500);
            }, 7200);
        }
    }

    /* ── Vida propia: de vez en cuando saluda o hace fuerza ───────── */
    setInterval(function () {
        if (document.hidden) { return; }
        avatar.play(Math.random() < 0.6 ? 'wave' : 'flex');
    }, 45000);
})();
