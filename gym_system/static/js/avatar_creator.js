/* 🧍 Creador del personaje 3D — Body-Fit
 *
 *  Cada opción (peinado, barba, ropa…) es una ficha con una miniatura 3D real,
 *  generada con el mismo motor del personaje. Las etiquetas, paletas y valores
 *  por defecto vienen del servidor (AvatarService), no se duplican aquí.
 *
 *  Atajos: Ctrl+Z deshacer · Ctrl+Shift+Z / Ctrl+Y rehacer · Ctrl+S guardar
 */
(function () {
    'use strict';

    var DATA = window.BF_AVATAR;
    var app  = document.getElementById('avatar-app');
    if (!DATA || !app) { return; }

    var stage     = document.getElementById('av-stage');
    var loading   = document.getElementById('av-loading');
    var noGL      = document.getElementById('av-nogl');
    var statusEl  = document.getElementById('av-status');
    var saveBtn   = document.getElementById('av-save');
    var undoBtn   = document.getElementById('av-undo');
    var redoBtn   = document.getElementById('av-redo');          // opcional
    var nameCard  = document.getElementById('av-namecard');
    var nameState = document.querySelector('#av-namecard-state span');

    var calm = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    function clone(o) { return JSON.parse(JSON.stringify(o)); }
    function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

    var cfg        = clone(DATA.config);
    var savedCfg   = DATA.saved ? clone(DATA.config) : null;     // lo último que está en el servidor
    var avatar     = null;
    var engineReady = false;
    var saving     = false;

    /* ── Etiquetas y paletas (desde el servidor, con respaldo) ───── */
    var LABELS = DATA.labels || {};
    var PAL    = DATA.palettes || {};
    var HAIR_COLORS  = PAL.hair  || ['#1a1a1a', '#6b3e1e', '#d9a441', '#c0392b', '#ecf0f1'];
    var CLOTH_COLORS = PAL.cloth || ['#ff5a2b', '#111111', '#ffffff', '#1565c0'];
    var EYE_COLORS   = PAL.eye   || ['#1b1b1b', '#3b2314', '#2e6da4'];

    function label(v) {
        return LABELS[v] || (String(v).charAt(0).toUpperCase() + String(v).slice(1));
    }

    /* ── Definición de las pestañas (focus = encuadre de la miniatura) ─
       Ya no hay listas de "dependencias": la caché del motor decide sola
       si una miniatura cambió según lo que realmente se ve en su encuadre. */
    var TABS = {
        'tab-body': [
            { type: 'skin',  key: 'skin',  label: 'Tono de piel' },
            { type: 'tiles', key: 'build', label: 'Contextura', focus: 'body' }
        ],
        'tab-hair': [
            { type: 'tiles', key: 'hair_style', label: 'Estilo de cabello', focus: 'head' },
            { type: 'color', key: 'hair_color', label: 'Color de cabello', palette: HAIR_COLORS },
            { type: 'tiles', key: 'beard', label: 'Barba', focus: 'face' }
        ],
        'tab-face': [
            { type: 'tiles', key: 'face', label: 'Expresión', focus: 'face' },
            { type: 'color', key: 'eye_color', label: 'Color de ojos', palette: EYE_COLORS }
        ],
        'tab-clothes': [
            { type: 'tiles',  key: 'top', label: 'Parte de arriba', focus: 'torso' },
            { type: 'color',  key: 'top_color',    label: 'Color de la camiseta', palette: CLOTH_COLORS },
            { type: 'toggle', key: 'logo',         label: 'Logo BODY-FIT en el pecho' },
            { type: 'tiles',  key: 'bottom', label: 'Pantalón', focus: 'legs' },
            { type: 'color',  key: 'bottom_color', label: 'Color del pantalón', palette: CLOTH_COLORS },
            { type: 'color',  key: 'shoes_color',  label: 'Color de zapatos', palette: CLOTH_COLORS }
        ],
        'tab-extras': [
            { type: 'tiles', key: 'accessory', label: 'Accesorio de cabeza', focus: 'head' },
            { type: 'color', key: 'acc_color', label: 'Color del accesorio', palette: CLOTH_COLORS },
            { type: 'tiles', key: 'item', label: 'Objeto en la mano', focus: 'hand' }
        ]
    };

    /* ── Utilidades DOM ───────────────────────────────────────────── */
    function h(tag, cls, html) {
        var e = document.createElement(tag);
        if (cls) { e.className = cls; }
        if (html !== undefined) { e.innerHTML = html; }
        return e;
    }

    var refreshers = [];    // repintan el estado activo de cada control

    /* ── Estado: tarjeta del usuario + barra inferior ─────────────── */
    // Con personaje guardado: ¿difiere de lo guardado? · Sin guardar aún: ¿difiere del inicial?
    function isDirty() { return savedCfg ? !same(cfg, savedCfg) : !same(cfg, DATA.defaults); }

    function paintState() {
        var dirty = isDirty();
        var st = dirty ? 'dirty' : (savedCfg ? 'saved' : 'new');
        nameCard.dataset.state = st;
        nameState.textContent = st === 'saved' ? 'Guardado' : (st === 'dirty' ? 'Sin guardar' : 'Nuevo');
        if (dirty) {
            say('Cambios sin guardar', 'small text-warning fw-semibold');
        } else if (savedCfg) {
            say('✓ Guardado — ya aparece en tu dashboard', 'small text-success fw-semibold');
        } else {
            say('Aún no has guardado tu personaje', 'small text-muted');
        }
    }

    function say(text, cls) {
        statusEl.textContent = text;
        statusEl.className = cls;
    }

    /* ── Deshacer / rehacer ───────────────────────────────────────── */
    var undoStack = [], redoStack = [], lastSnap = { key: '', at: 0 };

    function updateHistoryButtons() {
        undoBtn.disabled = undoStack.length === 0;
        if (redoBtn) { redoBtn.disabled = redoStack.length === 0; }
    }

    function snap(key) {
        var now = Date.now();
        // el selector de color dispara muchos eventos seguidos: una sola entrada por arrastre
        if (key && key === lastSnap.key && now - lastSnap.at < 900) { lastSnap.at = now; return; }
        lastSnap = { key: key || '', at: now };
        undoStack.push(JSON.stringify(cfg));
        if (undoStack.length > 60) { undoStack.shift(); }
        redoStack = [];                                  // una edición nueva borra el "rehacer"
        updateHistoryButtons();
    }

    function undo() {
        if (!undoStack.length) { return; }
        redoStack.push(JSON.stringify(cfg));
        cfg = JSON.parse(undoStack.pop());
        lastSnap = { key: '', at: 0 };
        applyAll();
        updateHistoryButtons();
    }

    function redo() {
        if (!redoStack.length) { return; }
        undoStack.push(JSON.stringify(cfg));
        cfg = JSON.parse(redoStack.pop());
        lastSnap = { key: '', at: 0 };
        applyAll();
        updateHistoryButtons();
    }

    function applyAll() {
        if (avatar) { avatar.setConfig(cfg); }
        refreshers.forEach(function (fn) { fn(); });
        paintState();
        invalidate();
    }

    function setValue(key, value) {
        if (cfg[key] === value) { return; }
        snap(key);
        cfg[key] = value;
        if (avatar) { avatar.setConfig(cfg); }
        refreshers.forEach(function (fn) { fn(); });
        paintState();
        invalidate();
    }

    /* ── Miniaturas 3D ────────────────────────────────────────────────
       Las que ya están en la caché del motor se pintan al instante; el
       resto va en una cola (una por turno) para no congelar la página. */
    var thumbEntries = [], queue = [], working = false, flushTimer = null;

    function paneActive(id) {
        var p = document.getElementById(id);
        return !!p && p.classList.contains('active');
    }

    function cfgFor(def, v) {
        var c = clone(cfg);
        c[def.key] = v;
        // para ver bien el peinado, la barba o la cara no deben taparse con un accesorio
        if (def.key === 'hair_style' || def.key === 'beard' || def.key === 'face') { c.accessory = 'ninguno'; }
        return c;
    }

    function setThumb(it, url) {
        if (url) {
            it.img.src = url;
            it.img.classList.add('loaded');
            it.box.classList.remove('empty');
        } else {
            it.box.classList.add('empty');
        }
    }

    function enqueue(entry) {
        if (entry.queued || !engineReady) { return; }
        entry.queued = true;
        entry.stale = false;
        entry.items.forEach(function (it) {
            var c = cfgFor(entry.def, it.v);
            var hit = window.BFAvatar.thumbnailPeek(c, entry.def.focus, 144);
            if (hit) { setThumb(it, hit); } else { queue.push({ e: entry, it: it }); }
        });
        if (!queue.some(function (j) { return j.e === entry; })) { entry.queued = false; return; }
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
            setThumb(job.it, window.BFAvatar.thumbnail(cfgFor(job.e.def, job.it.v), job.e.def.focus, 144));
        } catch (err) {
            job.it.box.classList.add('empty');
        }
        if (!queue.some(function (j) { return j.e === job.e; })) {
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

    function invalidate() {
        thumbEntries.forEach(function (e) { e.stale = true; });
        queue = [];                                                // trabajos viejos: se recalculan con lo nuevo
        thumbEntries.forEach(function (e) { e.queued = false; });
        clearTimeout(flushTimer);
        flushTimer = setTimeout(flush, 220);
    }

    /* ── Controles ────────────────────────────────────────────────── */
    function buildTiles(def, group, paneId) {
        var wrap = h('div', 'av-tiles');
        wrap.setAttribute('role', 'radiogroup');
        wrap.setAttribute('aria-label', def.label);
        var entry = { def: def, paneId: paneId, items: [], stale: true, queued: false };
        (DATA.options[def.key] || []).forEach(function (v) {
            var b = h('button', 'av-tile');
            b.type = 'button';
            b.title = label(v);
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-label', label(v));
            var box = h('span', 'av-tile-img');
            var img = h('img');
            img.alt = ''; img.draggable = false;
            box.appendChild(img);
            b.appendChild(box);
            b.appendChild(h('span', 'av-tile-name', label(v)));
            b.appendChild(h('span', 'av-tile-check', '<i class="fas fa-check" aria-hidden="true"></i>'));
            b.addEventListener('click', function () { setValue(def.key, v); });
            wrap.appendChild(b);
            entry.items.push({ v: v, img: img, box: box });
            refreshers.push(function () {
                var on = cfg[def.key] === v;
                b.classList.toggle('active', on);
                b.setAttribute('aria-checked', on ? 'true' : 'false');
            });
        });
        group.appendChild(wrap);
        thumbEntries.push(entry);
    }

    function buildSwatches(def, group, colors, withPicker) {
        var wrap = h('div', 'av-swatches');
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', def.label);
        colors.forEach(function (c) {
            var b = h('button', 'av-swatch');
            b.type = 'button';
            b.style.background = c;
            b.title = c;
            b.setAttribute('aria-label', def.label + ' ' + c);
            b.addEventListener('click', function () { setValue(def.key, c); });
            wrap.appendChild(b);
            refreshers.push(function () {
                var on = (cfg[def.key] || '').toLowerCase() === c;
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
        });
        if (withPicker) {
            var inp = h('input', 'av-color-input');
            inp.type = 'color';
            inp.title = 'Color personalizado';
            inp.setAttribute('aria-label', def.label + ': color personalizado');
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
            if (!pane) { return; }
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
        applyAll();
        if (avatar) { avatar.play('wave'); }
    }

    /* ── Guardar ──────────────────────────────────────────────────── */
    function csrfToken() {
        var m = document.querySelector('meta[name="csrf-token"]');
        return m ? m.getAttribute('content') : '';
    }

    function save() {
        if (saving) { return; }
        saving = true;
        saveBtn.disabled = true;
        var original = saveBtn.innerHTML;
        saveBtn.innerHTML = '<i class="fas fa-spinner fa-spin me-1" aria-hidden="true"></i>Guardando…';

        var headers = { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
        var token = csrfToken();
        if (token) { headers['X-CSRFToken'] = token; }          // listo para Flask-WTF CSRFProtect

        fetch(app.dataset.saveUrl, {
            method: 'POST',
            credentials: 'same-origin',
            headers: headers,
            body: JSON.stringify({ config: cfg })
        })
        .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
        .then(function (res) {
            if (res && res.ok) {
                cfg = res.config;
                savedCfg = clone(cfg);
                paintState();
                if (avatar) { avatar.play('flex'); }
            } else {
                say((res && res.error) || 'No se pudo guardar.', 'small text-danger fw-semibold');
            }
        })
        .catch(function () { say('Sin conexión. Intenta de nuevo.', 'small text-danger fw-semibold'); })
        .then(function () {
            saving = false;
            saveBtn.disabled = false;
            saveBtn.innerHTML = original;
        });
    }

    /* ── Foto del personaje ───────────────────────────────────────── */
    function snapshot() {
        if (!avatar) { return; }
        var a = document.createElement('a');
        a.href = avatar.snapshot();
        a.download = 'personaje-body-fit.png';
        document.body.appendChild(a);
        a.click();
        a.remove();
    }

    /* ── Motor 3D (carga diferida) ────────────────────────────────── */
    function startEngine() {
        window.BFAvatarLoader.ensure().then(function (BF) {
            avatar = BF.create(stage, cfg, { drag: true, platform: 'ring', reducedMotion: calm,
                                             label: 'Vista previa de tu personaje' });
            if (loading) { loading.remove(); }
            if (!avatar) { return noEngine(); }
            engineReady = true;
            if (!calm) { setTimeout(function () { avatar.play('wave'); }, 400); }
            setTimeout(flush, 40);
        }).catch(noEngine);
    }

    function noEngine(err) {
        if (err && window.console) { console.error('[Personaje 3D]', err); }   // deja rastro para diagnosticar
        if (loading) { loading.remove(); }
        noGL.classList.remove('d-none');
        document.querySelectorAll('.av-toolbar, .av-poses, .av-hint').forEach(function (e) { e.classList.add('d-none'); });
    }

    /* ── Arranque ─────────────────────────────────────────────────── */
    buildUI();
    paintState();
    updateHistoryButtons();
    startEngine();

    // Miniaturas: la pestaña visible primero; las demás al abrirlas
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
        cfg = clone(DATA.defaults);
        applyAll();
    });
    undoBtn.addEventListener('click', undo);
    if (redoBtn) { redoBtn.addEventListener('click', redo); }
    saveBtn.addEventListener('click', save);

    document.addEventListener('keydown', function (e) {
        if (!(e.ctrlKey || e.metaKey)) { return; }
        var k = e.key.toLowerCase();
        if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
        else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); }
        else if (k === 's') { e.preventDefault(); save(); }
    });

    window.addEventListener('beforeunload', function (e) {
        if (isDirty()) { e.preventDefault(); e.returnValue = ''; }
    });
})();
