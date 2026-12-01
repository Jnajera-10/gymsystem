/* 🧍 Creador del personaje 3D — Body-Fit
 *
 *  Cada opción (peinado, barba, ropa…) se muestra como una ficha con una
 *  miniatura 3D real, generada con el mismo motor del personaje.
 */
(function () {
    'use strict';

    var DATA = window.BF_AVATAR;
    var app  = document.getElementById('avatar-app');
    if (!DATA || !app) { return; }

    var stage    = document.getElementById('av-stage');
    var loading  = document.getElementById('av-loading');
    var noGL     = document.getElementById('av-nogl');
    var statusEl = document.getElementById('av-status');
    var saveBtn  = document.getElementById('av-save');
    var undoBtn  = document.getElementById('av-undo');
    var nameCard = document.getElementById('av-namecard');
    var nameState = document.querySelector('#av-namecard-state span');

    var cfg   = JSON.parse(JSON.stringify(DATA.config));
    var dirty = false;
    var avatar = null;

    /* ── Etiquetas en español ─────────────────────────────────────── */
    var L = {
        delgado: 'Delgado', normal: 'Normal', fuerte: 'Fuerte',
        calvo: 'Calvo', corto: 'Corto', rapado: 'Rapado', largo: 'Largo', cola: 'Cola',
        afro: 'Afro', mohicano: 'Mohicano', mono: 'Moño', rizado: 'Rizado',
        ninguna: 'Ninguna', barba: 'Barba', bigote: 'Bigote', perilla: 'Perilla',
        sonrisa: 'Sonrisa', feliz: 'Feliz', serio: 'Serio', guino: 'Guiño', sorpresa: 'Sorpresa',
        camiseta: 'Camiseta', tank: 'Esqueleto', hoodie: 'Buzo',
        shorts: 'Short',
        ninguno: 'Ninguno', gafas: 'Gafas', gafas_sol: 'Gafas de sol', gorra: 'Gorra',
        cinta: 'Cinta', audifonos: 'Audífonos', gorro_navidad: 'Gorro navideño 🎅',
        mancuerna: 'Mancuerna', botella: 'Botella', tablet: 'Tablet'
    };

    var HAIR_COLORS  = ['#1a1a1a', '#2b1b12', '#6b3e1e', '#a0612a', '#d9a441', '#f2d27a',
                        '#c0392b', '#e84393', '#2e86de', '#7f8c8d', '#ecf0f1'];
    var CLOTH_COLORS = ['#ff5a2b', '#111111', '#ffffff', '#c62828', '#1e6b3a', '#1565c0',
                        '#f5c542', '#7b1fa2', '#00838f', '#455a64', '#e84393'];
    var EYE_COLORS   = ['#1b1b1b', '#3b2314', '#2e6da4', '#2e8b57', '#7a8a99'];

    /* ── Definición de las pestañas ───────────────────────────────────
       focus = encuadre de la miniatura · deps = qué ajustes la cambian   */
    var TABS = {
        'tab-body': [
            { type: 'skin',  key: 'skin',  label: 'Tono de piel' },
            { type: 'tiles', key: 'build', label: 'Contextura', focus: 'body',
              deps: ['skin', 'top', 'top_color', 'bottom', 'bottom_color', 'shoes_color', 'hair_style', 'hair_color'] }
        ],
        'tab-hair': [
            { type: 'tiles', key: 'hair_style', label: 'Estilo de cabello', focus: 'head',
              deps: ['skin', 'hair_color'] },
            { type: 'color', key: 'hair_color', label: 'Color de cabello', palette: HAIR_COLORS },
            { type: 'tiles', key: 'beard', label: 'Barba', focus: 'face',
              deps: ['skin', 'hair_color', 'hair_style'] }
        ],
        'tab-face': [
            { type: 'tiles', key: 'face', label: 'Expresión', focus: 'face',
              deps: ['skin', 'eye_color', 'hair_style', 'hair_color', 'beard'] },
            { type: 'color', key: 'eye_color', label: 'Color de ojos', palette: EYE_COLORS }
        ],
        'tab-clothes': [
            { type: 'tiles',  key: 'top', label: 'Parte de arriba', focus: 'torso',
              deps: ['skin', 'top_color', 'build', 'logo'] },
            { type: 'color',  key: 'top_color',    label: 'Color de la camiseta', palette: CLOTH_COLORS },
            { type: 'toggle', key: 'logo',         label: 'Logo BODY-FIT en el pecho' },
            { type: 'tiles',  key: 'bottom', label: 'Pantalón', focus: 'legs',
              deps: ['skin', 'bottom_color', 'build', 'shoes_color'] },
            { type: 'color',  key: 'bottom_color', label: 'Color del pantalón', palette: CLOTH_COLORS },
            { type: 'color',  key: 'shoes_color',  label: 'Color de zapatos', palette: CLOTH_COLORS }
        ],
        'tab-extras': [
            { type: 'tiles', key: 'accessory', label: 'Accesorio de cabeza', focus: 'head',
              deps: ['skin', 'hair_style', 'hair_color', 'acc_color'] },
            { type: 'color', key: 'acc_color', label: 'Color del accesorio', palette: CLOTH_COLORS },
            { type: 'tiles', key: 'item', label: 'Objeto en la mano', focus: 'hand',
              deps: ['skin', 'top', 'top_color', 'build'] }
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

    var refreshers = [];    // repintan el estado activo de cada control

    /* ── Estado: tarjeta del usuario + barra inferior ─────────────── */
    function setState(st) {
        nameCard.dataset.state = st;
        nameState.textContent = st === 'saved' ? 'Guardado' : (st === 'dirty' ? 'Sin guardar' : 'Nuevo');
    }

    function markDirty() {
        dirty = true;
        setState('dirty');
        statusEl.textContent = 'Cambios sin guardar';
        statusEl.className = 'small text-warning fw-semibold';
    }

    /* ── Deshacer ─────────────────────────────────────────────────── */
    var history = [], lastSnap = { key: '', at: 0 };

    function updateUndo() { undoBtn.disabled = history.length === 0; }

    function snap(key) {
        var now = Date.now();
        // el selector de color dispara muchos eventos seguidos: una sola entrada por arrastre
        if (key && key === lastSnap.key && now - lastSnap.at < 900) { lastSnap.at = now; return; }
        lastSnap = { key: key || '', at: now };
        history.push(JSON.stringify(cfg));
        if (history.length > 40) { history.shift(); }
        updateUndo();
    }

    function undo() {
        if (!history.length) { return; }
        cfg = JSON.parse(history.pop());
        lastSnap = { key: '', at: 0 };
        applyAll();
        markDirty();
        updateUndo();
    }

    function applyAll() {
        if (avatar) { avatar.setConfig(cfg); }
        refreshers.forEach(function (fn) { fn(); });
        invalidate();
    }

    function setValue(key, value) {
        if (cfg[key] === value) { return; }
        snap(key);
        cfg[key] = value;
        markDirty();
        if (avatar) { avatar.setConfig(cfg); }
        refreshers.forEach(function (fn) { fn(); });
        invalidate(key);
    }

    /* ── Miniaturas 3D (cola: una por turno para no congelar la página) ── */
    var thumbEntries = [], queue = [], working = false, flushTimer = null;

    function paneActive(id) {
        var p = document.getElementById(id);
        return !!p && p.classList.contains('active');
    }

    function cfgFor(def, v) {
        var c = JSON.parse(JSON.stringify(cfg));
        c[def.key] = v;
        // para ver bien el peinado, la barba o la cara no deben taparse con un accesorio
        if (def.key === 'hair_style' || def.key === 'beard' || def.key === 'face') { c.accessory = 'ninguno'; }
        return c;
    }

    function enqueue(entry) {
        if (entry.queued) { return; }
        entry.queued = true;
        entry.stale = false;
        entry.items.forEach(function (it) { queue.push({ e: entry, it: it }); });
        pump();
    }

    function pump() {
        if (working) { return; }
        working = true;
        setTimeout(step, 10);
    }

    function step() {
        var job = queue.shift();
        if (!job) { working = false; return; }
        try {
            var url = window.BFAvatar.thumbnail(cfgFor(job.e.def, job.it.v), job.e.def.focus, 144);
            if (url) {
                job.it.img.src = url;
                job.it.img.classList.add('loaded');
            } else {
                job.it.box.classList.add('empty');
            }
        } catch (err) {
            job.it.box.classList.add('empty');
        }
        var more = queue.some(function (j) { return j.e === job.e; });
        if (!more) {
            job.e.queued = false;
            if (job.e.stale && paneActive(job.e.paneId)) { enqueue(job.e); }
        }
        setTimeout(step, 8);
    }

    function flush() {
        thumbEntries.forEach(function (e) {
            if (e.stale && paneActive(e.paneId)) { enqueue(e); }
        });
    }

    function invalidate(changedKey) {
        thumbEntries.forEach(function (e) {
            if (!changedKey || e.def.deps.indexOf(changedKey) !== -1) { e.stale = true; }
        });
        clearTimeout(flushTimer);
        flushTimer = setTimeout(flush, 220);
    }

    /* ── Controles ────────────────────────────────────────────────── */
    function buildTiles(def, group, paneId) {
        var wrap = h('div', 'av-tiles');
        var entry = { def: def, paneId: paneId, items: [], stale: true, queued: false };
        (DATA.options[def.key] || []).forEach(function (v) {
            var b = h('button', 'av-tile');
            b.type = 'button';
            b.title = label(def, v);
            var box = h('span', 'av-tile-img');
            var img = h('img');
            img.alt = ''; img.draggable = false;
            box.appendChild(img);
            b.appendChild(box);
            b.appendChild(h('span', 'av-tile-name', label(def, v)));
            b.appendChild(h('span', 'av-tile-check', '<i class="fas fa-check"></i>'));
            b.addEventListener('click', function () { setValue(def.key, v); });
            wrap.appendChild(b);
            entry.items.push({ v: v, img: img, box: box });
            refreshers.push(function () { b.classList.toggle('active', cfg[def.key] === v); });
        });
        group.appendChild(wrap);
        thumbEntries.push(entry);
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
                if (def.type === 'tiles')  { buildTiles(def, group, tabId); }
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
        snap('');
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
        applyAll();
        if (avatar) { avatar.play('wave'); }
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
                setState('saved');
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

    /* ── Foto del personaje ───────────────────────────────────────── */
    function snapshot() {
        if (!avatar) { return; }
        var url = avatar.snapshot();
        var a = document.createElement('a');
        a.href = url;
        a.download = 'personaje-body-fit.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    /* ── Arranque ─────────────────────────────────────────────────── */
    buildUI();
    setState(DATA.saved ? 'saved' : 'new');

    avatar = window.BFAvatar && BFAvatar.create(stage, cfg, { drag: true, platform: 'ring' });
    if (loading) { loading.remove(); }
    if (!avatar) {
        noGL.classList.remove('d-none');
        document.querySelectorAll('.av-toolbar, .av-poses, .av-hint').forEach(function (e) { e.classList.add('d-none'); });
    } else {
        setTimeout(function () { avatar.play('wave'); }, 400);
    }

    // Miniaturas: la pestaña visible primero; las demás al abrirlas
    setTimeout(flush, 80);
    document.querySelectorAll('#av-tabs [data-bs-toggle="pill"]').forEach(function (btn) {
        btn.addEventListener('shown.bs.tab', function () { setTimeout(flush, 30); });
    });

    document.querySelectorAll('[data-act]').forEach(function (b) {
        b.addEventListener('click', function () { if (avatar) { avatar.play(b.dataset.act); } });
    });
    document.querySelectorAll('[data-zoom]').forEach(function (b) {
        b.addEventListener('click', function () {
            if (!avatar) { return; }
            if (b.dataset.zoom === 'in') { avatar.zoomBy(0.85); }
            else if (b.dataset.zoom === 'out') { avatar.zoomBy(1.18); }
            else { avatar.resetView(); }
        });
    });
    document.getElementById('av-snap').addEventListener('click', snapshot);
    document.getElementById('av-random').addEventListener('click', randomize);
    document.getElementById('av-reset').addEventListener('click', function () {
        snap('');
        cfg = JSON.parse(JSON.stringify(DATA.defaults));
        markDirty();
        applyAll();
    });
    undoBtn.addEventListener('click', undo);
    saveBtn.addEventListener('click', save);

    document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
            e.preventDefault();
            undo();
        }
    });

    if (!DATA.saved) {
        statusEl.textContent = 'Aún no has guardado tu personaje';
        statusEl.className = 'small text-muted';
    }

    window.addEventListener('beforeunload', function (e) {
        if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
})();
