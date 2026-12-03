/* Prueba del creador en un navegador real (Chromium vía Playwright) con el motor 3D simulado.
 *     NODE_PATH=$(npm root -g) node tests/avatar_creator_browser.js
 */
const { chromium } = require('playwright');
const assert = require('assert'), fs = require('fs'), path = require('path');
const JS = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'avatar_creator.js'), 'utf8');

const OPTIONS = {
    hair_style: ['calvo','corto','afro'], beard: ['ninguna','barba'], face: ['sonrisa','feliz'],
    build: ['delgado','normal','fuerte'], top: ['camiseta','tank'], bottom: ['shorts','largo'],
    accessory: ['ninguno','gorra'], item: ['ninguno','tablet']
};
const DEFAULTS = { skin:'#e0ac80', hair_style:'corto', hair_color:'#2b1b12', beard:'ninguna', eye_color:'#1b1b1b',
    face:'sonrisa', build:'fuerte', top:'camiseta', top_color:'#111111', logo:true, bottom:'shorts',
    bottom_color:'#2c3e50', shoes_color:'#f5f5f5', accessory:'ninguno', acc_color:'#ff5a2b', item:'ninguno' };

const PAGE = `<!doctype html><meta name="csrf-token" content="tok123"><body>
<div id="avatar-app" data-save-url="/avatar/save">
 <div id="av-stage"><div id="av-loading"></div><div id="av-nogl" class="d-none"></div>
  <div id="av-namecard" data-state="new"><span id="av-namecard-state"><i></i><span></span></span></div>
  <div class="av-toolbar"></div><div class="av-hint"></div></div><div class="av-poses"></div>
 <ul id="av-tabs"></ul>
 <div id="tab-body" class="active"></div><div id="tab-hair"></div><div id="tab-face"></div>
 <div id="tab-clothes"></div><div id="tab-extras"></div>
 <button id="av-undo" disabled></button><button id="av-redo" disabled></button>
 <button id="av-random"></button><button id="av-reset"></button><span id="av-status"></span>
 <button id="av-save">Guardar</button><button id="av-snap"></button>
</div>`;

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage();
    const errors = []; page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && errors.push(m.text()));
    await page.setContent(PAGE);
    await page.evaluate(({ OPTIONS, DEFAULTS }) => {
        window.BF_AVATAR = { config: DEFAULTS, defaults: DEFAULTS, options: OPTIONS, saved: false,
            skins: ['#ffdfc4','#e0ac80','#8d5524'], labels: { fuerte: 'Fuerte', delgado: 'Delgado' },
            palettes: { hair: ['#1a1a1a'], cloth: ['#ff5a2b'], eye: ['#1b1b1b'] } };
        window.__thumbCalls = 0; window.__cache = {}; window.__saves = [];
        const fakeAv = { setConfig() {}, getConfig() {}, play() {}, snapshot: () => 'data:', zoomBy() {}, resetView() {}, dispose() {} };
        const key = (c, f) => f + JSON.stringify(c);
        window.BFAvatar = { thumbnailPeek: (c, f) => window.__cache[key(c, f)] || null,
            thumbnail: (c, f) => { window.__thumbCalls++; return window.__cache[key(c, f)] = 'data:image/png;base64,' + 'X'.repeat(90); } };
        window.BFAvatarLoader = { ensure: () => Promise.resolve({ create: () => fakeAv }) };
        window.fetch = (url, opts) => { window.__saves.push({ url, headers: opts.headers, body: JSON.parse(opts.body) });
            const cfg = JSON.parse(opts.body).config;
            return Promise.resolve({ json: () => Promise.resolve({ ok: true, config: cfg }) }); };
    }, { OPTIONS, DEFAULTS });
    await page.addScriptTag({ content: JS });
    await page.waitForTimeout(400);

    const state = () => page.getAttribute('#av-namecard', 'data-state');
    const status = () => page.textContent('#av-status');

    // 1) construcción + accesibilidad
    assert.strictEqual(await page.locator('#tab-body .av-tile').count(), 3, 'fichas de contextura');
    assert.strictEqual(await page.locator('#tab-body .av-swatch').count(), 3, 'tonos de piel');
    assert.strictEqual(await page.getAttribute('#tab-body .av-tile.active', 'aria-checked'), 'true');
    assert.strictEqual(await page.getAttribute('#tab-body .av-tile[title="Delgado"]', 'role'), 'radio');
    assert((await page.getAttribute('#tab-body .av-swatch', 'aria-label')).includes('#'), 'aria-label en muestras');
    assert.strictEqual(await state(), 'new');
    console.log('✔ UI construida con roles ARIA y etiquetas del servidor');

    // 2) miniaturas: se dibujan solo las de la pestaña activa y se reutilizan de la caché
    await page.waitForFunction(() => document.querySelectorAll('#tab-body img.loaded').length === 3);
    const calls1 = await page.evaluate(() => window.__thumbCalls);
    assert.strictEqual(calls1, 3);
    console.log('✔ miniaturas de la pestaña activa:', calls1);

    // 3) cambio → sin guardar → deshacer → "nuevo" → rehacer
    await page.click('#tab-body .av-tile[title="Delgado"]');
    assert.strictEqual(await state(), 'dirty'); assert.match(await status(), /sin guardar/i);
    assert.strictEqual(await page.isDisabled('#av-undo'), false);
    await page.keyboard.press('Control+z');
    assert.strictEqual(await state(), 'new', 'volver al estado inicial no es "sin guardar"');
    assert.strictEqual(await page.isDisabled('#av-redo'), false);
    await page.keyboard.press('Control+Shift+Z');
    assert.strictEqual(await state(), 'dirty');
    console.log('✔ deshacer / rehacer (Ctrl+Z, Ctrl+Shift+Z) y estado "sin guardar" fiel');

    // 4) guardar: cabecera CSRF, estado guardado, y volver a lo guardado = limpio
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => document.querySelector('#av-namecard').dataset.state === 'saved');
    const saves = await page.evaluate(() => window.__saves);
    assert.strictEqual(saves.length, 1); assert.strictEqual(saves[0].headers['X-CSRFToken'], 'tok123');
    assert.strictEqual(saves[0].body.config.build, 'delgado');
    await page.click('#tab-body .av-tile[title="Fuerte"]');
    assert.strictEqual(await state(), 'dirty');
    await page.click('#av-undo');
    assert.strictEqual(await state(), 'saved', 'deshacer hasta lo guardado debe quedar limpio');
    console.log('✔ guardar (Ctrl+S) con X-CSRFToken; deshacer hasta lo guardado = limpio');

    // 5) la caché evita redibujar al volver a una configuración ya vista
    const before = await page.evaluate(() => window.__thumbCalls);
    await page.click('#tab-body .av-tile[title="Delgado"]'); await page.waitForTimeout(450);
    await page.click('#av-undo'); await page.waitForTimeout(450);
    const after = await page.evaluate(() => window.__thumbCalls);
    assert(after - before <= 3, `se esperaba reutilizar miniaturas, pero se dibujaron ${after - before} nuevas`);
    console.log('✔ caché de miniaturas reutilizada (nuevas dibujadas:', after - before + ')');

    // 6) aleatorio y restablecer
    await page.click('#av-random'); assert.strictEqual(await state(), 'dirty');
    await page.click('#av-reset'); await page.click('#av-save');
    await page.waitForFunction(() => window.__saves.length === 2);
    console.log('✔ aleatorio / restablecer / guardar');

    assert.deepStrictEqual(errors, [], 'errores en consola: ' + errors.join(' | '));
    console.log('\nTODO OK'); await browser.close();
})().catch(e => { console.error('FALLÓ:', e.message); process.exit(1); });
