/* Prueba del cargador y del dashboard en Chromium real (red simulada).
 *     NODE_PATH=$(npm root -g) node tests/avatar_loader_browser.js
 */
const { chromium } = require('playwright');
const assert = require('assert'), fs = require('fs'), path = require('path');
const read = f => fs.readFileSync(path.join(__dirname, '..', 'static', 'js', f), 'utf8');
const LOADER = read('avatar_loader.js'), DASH = read('avatar_dashboard.js');

const HTML = `<!doctype html><body>
<div id="bf-avatar-wrap" data-name="Ana" data-greet="1" data-saved="1">
  <div id="bf-avatar-bubble"></div><div id="bf-avatar-stage"></div></div>
<script src="http://t.test/js/avatar_loader.js" data-engine="http://t.test/js/avatar3d.js"
        data-three-local="http://t.test/vendor/three.min.js"></script>
<script>window.BF_AVATAR_CFG = {};</script>`;

async function scenario(browser, { width, routes }) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    const hits = [];
    await page.route('**/*', route => {
        const u = route.request().url(); hits.push(u);
        if (u === 'http://t.test/') { return route.fulfill({ contentType: 'text/html', body: HTML }); }
        if (u.endsWith('/js/avatar_loader.js')) { return route.fulfill({ contentType: 'text/javascript', body: LOADER }); }
        if (u.endsWith('/js/avatar3d.js')) {
            return route.fulfill({ contentType: 'text/javascript',
                body: 'window.BFAvatar={create:function(){window.__created=(window.__created||0)+1;return {play:function(){},dispose:function(){}};}};' });
        }
        for (const [needle, status, body] of routes) {
            if (u.includes(needle)) { return route.fulfill({ status, contentType: 'text/javascript', body: body || '' }); }
        }
        return route.abort();
    });
    await page.addInitScript(() => {            // WebGL "disponible" para esta prueba
        const orig = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (t) { return /webgl/.test(t) ? {} : orig.apply(this, arguments); };
        window.WebGLRenderingContext = window.WebGLRenderingContext || function () {};
    });
    await page.goto('http://t.test/');
    await page.addScriptTag({ content: DASH });
    await page.waitForTimeout(600);
    const out = { hits, created: await page.evaluate(() => window.__created || 0),
                  three: await page.evaluate(() => !!window.THREE) };
    await ctx.close(); return out;
}

(async () => {
    const browser = await chromium.launch();
    const THREE_OK = 'window.THREE={ok:1};';

    // 1) escritorio con archivo local disponible → usa solo el local
    let r = await scenario(browser, { width: 1200, routes: [['/vendor/three.min.js', 200, THREE_OK]] });
    assert.strictEqual(r.created, 1); assert(r.three);
    assert(!r.hits.some(u => u.includes('cdnjs') || u.includes('jsdelivr')), 'no debe tocar los CDN');
    console.log('✔ escritorio: usa Three.js propio y crea el personaje');

    // 2) local 404 y cdnjs caído → cae a jsDelivr
    r = await scenario(browser, { width: 1200, routes: [['/vendor/three.min.js', 404], ['cdnjs.cloudflare.com', 503], ['cdn.jsdelivr.net', 200, THREE_OK]] });
    assert.strictEqual(r.created, 1);
    const order = r.hits.filter(u => /three/.test(u)).map(u => u.includes('cdnjs') ? 'cdnjs' : u.includes('jsdelivr') ? 'jsd' : 'local');
    assert.deepStrictEqual(order, ['local', 'cdnjs', 'jsd']);
    console.log('✔ cadena de respaldo local → cdnjs → jsDelivr:', order.join(' → '));

    // 3) celular (< 768 px) → no descarga NADA
    r = await scenario(browser, { width: 390, routes: [['/vendor/three.min.js', 200, THREE_OK]] });
    assert.strictEqual(r.created, 0);
    assert(!r.hits.some(u => /three|avatar3d/.test(u)), 'en celular no debe descargar Three.js ni el motor: ' + r.hits.join(','));
    console.log('✔ celular: 0 descargas de Three.js / motor');

    // 4) todo caído → el bloque del personaje se oculta sin romper nada
    r = await scenario(browser, { width: 1200, routes: [['three', 503]] });
    assert.strictEqual(r.created, 0);
    console.log('✔ sin red: falla en silencio');

    console.log('\nTODO OK'); await browser.close();
})().catch(e => { console.error('FALLÓ:', e.message); process.exit(1); });
