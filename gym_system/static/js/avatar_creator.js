/* 🧍 Creador del personaje 3D — Body-Fit */
(function () {
    'use strict';

    var DATA = window.BF_AVATAR;
    var app  = document.getElementById('avatar-app');
    if (!DATA || !app) { return; }

    var stage   = document.getElementById('av-stage');
    var loading = document.getElementById('av-loading');
    var noGL    = document.getElementById('av-nogl');
    var statusEl = document.getElementById('av-status');
    var saveBtn  = document.getElementById('av-save');

    var cfg   = JSON.parse(JSON.stringify(DATA.config));
    var dirty = false;
    var avatar = null;

    /* ── Etiquetas en español ─────────────────────────────────────── */
    var L = {
        // contextura
        delgado: 'Delgado', normal: 'Normal', fuerte: 'Fuerte',
        // cabello
        calvo: 'Calvo', corto: 'Corto', rapado: 'Rapado', largo: 'Largo', cola: 'Cola',
        afro: 'Afro', mohicano: 'Mohicano', mono: 'Moño', rizado: 'Rizado',
        // barba
        ninguna: 'Ninguna', barba: 'Barba', bigote: 'Bigote', perilla: 'Perilla',
        // cara
        sonrisa: 'Sonrisa', feliz: 'Feliz', serio: 'Serio', guino: 'Guiño', sorpresa: 'Sorpresa',
        // ropa
        camiseta: 'Camiseta', tank: 'Esqueleto', hoodie: 'Buzo',
        shorts: 'Short', 'largo_pant': 'Largo',
        // accesorios
        ninguno: 'Ninguno', gafas: 'Gafas', gafas_sol: 'Gafas de sol', gorra: 'Gorra',
        cinta: 'Cinta', audifonos: 'Audífonos', gorro_navidad: 'Gorro navideño 🎅',
        // objeto
        mancuerna: 'Mancuerna', botella: 'Botella', tablet: 'Tablet'
    };

    var HAIR_COLORS  = ['#1a1a1a', '#2b1b12', '#6b3e1e', '#a0612a', '#d9a441', '#f2d27a',
                        '#c0392b', '#e84393', '#2e86de', '#7f8c8d', '#ecf0f1'];
    var CLOTH_COLORS = ['#ff5a2b', '#111111', '#ffffff', '#c62828', '#1e6b3a', '#1565c0',
                        '#f5c542', '#7b1fa2', '#00838f', '#455a64', '#e84393'];
    var EYE_COLORS   = ['#1b1b1b', '#3b2314', '#2e6da4', '#2e8b57', '#7a8a99'];

    /* ── Definición de las pestañas ───────────────────────────────── */
    var TABS = {
        'tab-body': [
            { type: 'skin',  key: 'skin',  label: 'Tono de piel' },
            { type: 'chips', key: 'build', label: 'Contextura' }
        ],
        'tab-hair': [
            { type: 'chips', key: 'hair_style', label: 'Estilo de cabello' },
            { type: 'color', key: 'hair_color', label: 'Color de cabello', palette: HAIR_COLORS },
            { type: 'chips', key: 'beard',      label: 'Barba' }
        ],
        'tab-face': [
            { type: 'chips', key: 'face',      label: 'Expresión' },
            { type: 'color', key: 'eye_color', label: 'Color de ojos', palette: EYE_COLORS }
        ],
        'tab-clothes': [
            { type: 'chips',  key: 'top',          label: 'Parte de arriba' },
            { type: 'color',  key: 'top_color',    label: 'Color de la camiseta', palette: CLOTH_COLORS },
            { type: 'toggle', key: 'logo',         label: 'Logo BODY-FIT en el pecho' },
            { type: 'chips',  key: 'bottom',       label: 'Pantalón', labels: { largo: 'Largo', shorts: 'Short' } },
            { type: 'color',  key: 'bottom_color', label: 'Color del pantalón', palette: CLOTH_COLORS },
            { type: 'color',  key: 'shoes_color',  label: 'Color de zapatos', palette: CLOTH_COLORS }
        ],
        'tab-extras': [
            { type: 'chips', key: 'accessory', label: 'Accesorio de cabeza' },
            { type: 'color', key: 'acc_color', label: 'Color del accesorio', palette: CLOTH_COLORS },
            { type: 'chips', key: 'item',      label: 'Objeto en la mano' }
        ]
    };

    /* ── Utilidades DOM ───────────────────────────────────────────── */
    function h(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) { e.className = cls; }
        if (html !== undefined) { e.innerHTML = html; }
        return e;
    }

    function label(def, v) {
        if (def.labels && def.labels[v]) { return def.labels[v]; }
        return L[v] || (v.charAt(0).toUpperCase() + v.slice(1));
    }

    var refreshers = [];    // funciones que repintan el estado activo de cada control

    function setValue(key, value) {
        if (cfg[key] === value) { return; }
        cfg[key] = value;
        markDirty();
        if (avatar) { avatar.setConfig(cfg); }
        refreshers.forEach(function (fn) { fn(); });
    }

    function markDirty() {
        dirty = true;
        statusEl.textContent = 'Cambios sin guardar';
        statusEl.className = 'small text-warning fw-semibold';
    }

    /* ── Controles ────────────────────────────────────────────────── */
    function buildChips(def, group) {
        var wrap = h('div', 'av-chips');
        var list = DATA.options[def.key] || [];
        list.forEach(function (v) {
            var b = h('button', 'av-chip', label(def, v));
            b.type = 'button';
            b.addEventListener('click', function () { setValue(def.key, v); });
            wrap.appendChild(b);
            refreshers.push(function () { b.classList.toggle('active', cfg[def.key] === v); });
        });
        group.appendChild(wrap);
    }

    function buildSwatches(def, group, colors, withPicker) {
        var wrap = h('div', 'av-swatches');
        colors.forEach(function (c) {
            var b = h('button', 'av-swatch');
            b.type = 'button';
            b.style.background = c;
            b.title = c;
            b.addEventListener('click', function () { setValue(def.key, c); });
            wrap.appendChild(b);
            refreshers.push(function () { b.classList.toggle('active', (cfg[def.key] || '').toLowerCase() === c); });
        });
        if (withPicker) {
            var inp = h('input', 'av-color-input');
            inp.type = 'color';
            inp.title = 'Color personalizado';
            inp.value = cfg[def.key];
            inp.addEventListener('input', function () { setValue(def.key, inp.value.toLowerCase()); });
            wrap.appendChild(inp);
            refreshers.push(function () { inp.value = cfg[def.key]; });
        }
        group.appendChild(wrap);
    }

    function buildToggle(def, group) {
        var wrap = h('div', 'form-check form-switch');
        var inp = h('input', 'form-check-input');
        inp.type = 'checkbox'; inp.id = 'av-' + def.key;
        var lb = h('label', 'form-check-label', def.label);
        lb.setAttribute('for', inp.id);
        inp.addEventListener('change', function () { setValue(def.key, inp.checked); });
        wrap.appendChild(inp); wrap.appendChild(lb);
        group.appendChild(wrap);
        refreshers.push(function () { inp.checked = !!cfg[def.key]; });
    }

    function buildUI() {
        Object.keys(TABS).forEach(function (tabId) {
            var pane = document.getElementById(tabId);
            TABS[tabId].forEach(function (def) {
                var group = h('div', 'av-group');
                if (def.type !== 'toggle') { group.appendChild(h('div', 'av-label', def.label)); }
                if (def.type === 'chips')  { buildChips(def, group); }
                if (def.type === 'skin')   { buildSwatches(def, group, DATA.skins, false); }
                if (def.type === 'color')  { buildSwatches(def, group, def.palette, true); }
                if (def.type === 'toggle') { buildToggle(def, group); }
                pane.appendChild(group);
            });
        });
        refreshers.forEach(function (fn) { fn(); });
    }

    /* ── Aleatorio ────────────────────────────────────────────────── */
    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    function randomize() {
        var o = DATA.options;
        cfg.skin       = pick(DATA.skins);
        cfg.hair_style = pick(o.hair_style);
        cfg.hair_color = pick(HAIR_COLORS);
        cfg.beard      = Math.random() < 0.7 ? 'ninguna' : pick(o.beard);
        cfg.eye_color  = pick(EYE_COLORS);
        cfg.face       = pick(o.face);
        cfg.build      = pick(o.build);
        cfg.top        = pick(o.top);
        cfg.top_color  = pick(CLOTH_COLORS);
        cfg.logo       = Math.random() < 0.8;
        cfg.bottom     = pick(o.bottom);
        cfg.bottom_color = pick(CLOTH_COLORS);
        cfg.shoes_color  = pick(CLOTH_COLORS);
        cfg.accessory  = Math.random() < 0.4 ? 'ninguno' : pick(o.accessory.filter(function (a) { return a !== 'gorro_navidad'; }));
        cfg.acc_color  = pick(CLOTH_COLORS);
        cfg.item       = Math.random() < 0.5 ? 'ninguno' : pick(o.item);
        markDirty();
        if (avatar) { avatar.setConfig(cfg); avatar.play('wave'); }
        refreshers.forEach(function (fn) { fn(); });
    }

    /* ── Guardar ──────────────────────────────────────────────────── */
    function save() {
        saveBtn.disabled = true;
        var original = saveBtn.innerHTML;
        saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-1"></i>Guardando…';

        fetch(app.dataset.saveUrl, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
            body: JSON.stringify({ config: cfg })
        })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        .then(function (res) {
            if (res && res.ok) {
                cfg = res.config;
                dirty = false;
                statusEl.textContent = '✓ Guardado — ya aparece en tu dashboard';
                statusEl.className = 'small text-success fw-semibold';
                if (avatar) { avatar.play('flex'); }
            } else {
                statusEl.textContent = (res && res.error) || 'No se pudo guardar.';
                statusEl.className = 'small text-danger fw-semibold';
            }
        })
        .catch(function () {
            statusEl.textContent = 'Sin conexión. Intenta de nuevo.';
            statusEl.className = 'small text-danger fw-semibold';
        })
        .then(function () {
            saveBtn.disabled = false;
            saveBtn.innerHTML = original;
        });
    }

    /* ── Arranque ─────────────────────────────────────────────────── */
    buildUI();

    avatar = window.BFAvatar && BFAvatar.create(stage, cfg, { drag: true, platform: 'ring' });
    if (loading) { loading.remove(); }
    if (!avatar) {
        noGL.classList.remove('d-none');
    } else {
        setTimeout(function () { avatar.play('wave'); }, 400);
    }

    document.querySelectorAll('[data-act]').forEach(function (b) {
        b.addEventListener('click', function () { if (avatar) { avatar.play(b.dataset.act); } });
    });
    document.getElementById('av-random').addEventListener('click', randomize);
    document.getElementById('av-reset').addEventListener('click', function () {
        cfg = JSON.parse(JSON.stringify(DATA.defaults));
        markDirty();
        if (avatar) { avatar.setConfig(cfg); }
        refreshers.forEach(function (fn) { fn(); });
    });
    saveBtn.addEventListener('click', save);

    if (!DATA.saved) {
        statusEl.textContent = 'Aún no has guardado tu personaje';
        statusEl.className = 'small text-muted';
    }

    window.addEventListener('beforeunload', function (e) {
        if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
})();
