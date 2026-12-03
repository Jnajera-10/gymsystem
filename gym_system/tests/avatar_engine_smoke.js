/* Prueba de humo del motor 3D SIN navegador ni Three.js real.
 * Sustituye THREE por un "doble" genérico y ejecuta todo el código de construcción,
 * animación, miniaturas y limpieza para cazar errores de referencias/lógica.
 * (No valida cómo SE VE; para eso hay que abrirlo en el navegador.)
 *     node tests/avatar_engine_smoke.js
 */
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');

function generic(name) {
    const target = function () {};
    return new Proxy(target, {
        get(t, k) {
            if (k === Symbol.toPrimitive) { return () => 0; }
            if (k === 'then') { return undefined; }
            if (k in t) { return t[k]; }
            if (k === 'userData') { t.userData = t.userData || {}; return t.userData; }
            if (k === 'children') { return t.children || (t.children = []); }
            if (k === 'isMesh' || k === 'isMeshBasicMaterial') { return false; }
            if (/^[rgb]$/.test(String(k))) { return 0.5; }
            if (k === 'toDataURL') { return () => 'data:image/png;base64,' + 'A'.repeat(100); }
            if (k === 'getStyle') { return () => 'rgb(10,10,10)'; }
            if (k === 'getHex') { return () => 0; }
            return generic(String(k));
        },
        set(t, k, v) { t[k] = v; return true; },
        apply() { return generic('ret'); },
        construct() { return generic('inst'); }
    });
}
let renderers = 0, contextLost = 0;

/* Grafo de escena y materiales "de verdad" (a diferencia del resto, que es genérico), para que
   traverse()/fixColors()/disposeTree() se ejecuten con materiales y texturas reales.
   Detalle importante: en Three.js r128 una Texture NO trae `userData` (los materiales sí). */
class Node {
    constructor(geometry, material) {
        this.geometry = geometry; this.material = material; this.children = []; this.userData = {};
        this.position = generic('p'); this.rotation = generic('r'); this.scale = generic('s'); this.shadow = generic('sh'); this.target = generic('t');
    }
    add() { for (const c of arguments) { this.children.push(c); } return this; }
    remove(c) { this.children = this.children.filter(x => x !== c); return this; }
    traverse(f) { f(this); this.children.forEach(c => c && c.traverse && c.traverse(f)); }
    getObjectByName() { return null; }
    clone() { const n = new this.constructor(this.geometry, this.material); n.children = this.children.slice(); return n; }
    lookAt() {} updateMatrixWorld() {} updateMatrix() {} applyMatrix4() {} getWorldPosition() { return generic('v'); }
}
class Mesh extends Node { get isMesh() { return true; } }
class Light extends Node { constructor() { super(); } }      // (color, intensidad…): no son geometría/material
class Mat {
    constructor(o) { Object.assign(this, o || {}); this.userData = {}; for (const k of ['color', 'emissive']) { if (!this[k] || typeof this[k] !== 'object') { this[k] = generic(k); } } }   // como el Material real: siempre un objeto Color
    get isMeshBasicMaterial() { return this.constructor.name === 'MeshBasicMaterial'; }
    dispose() {}
}
const MATS = {};
const matClass = n => MATS[n] || (MATS[n] = { [n]: class extends Mat {} }[n]);
const THREE = new Proxy({}, { get(_, k) {
    if (/Material$/.test(String(k))) { return matClass(String(k)); }
    if (k === 'Mesh' || k === 'SkinnedMesh') { return Mesh; }
    if (['Group', 'Scene', 'Points', 'Object3D', 'Line', 'LineSegments', 'Sprite'].includes(k)) { return Node; }
    if (/Light$/.test(String(k))) { return Light; }
    if (k === 'WebGLRenderer') {
        return function () {
            renderers++;
            return {
                domElement: { style: {}, setAttribute() {}, addEventListener() {}, removeEventListener() {},
                              toDataURL: () => 'data:image/png;base64,' + 'B'.repeat(200 + renderers), parentNode: null,
                              remove() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 200 }) },
                setPixelRatio() {}, setSize() {}, setClearColor() {}, render() {}, dispose() {},
                forceContextLoss() { contextLost++; }, shadowMap: {}, capabilities: {}
            };
        };
    }
    if (k === 'Clock') { return function () { return { getDelta: () => 0.016, getElapsedTime: () => 1 }; }; }
    if (k === 'CanvasTexture') { return function () { return { dispose() { global.__texDisposed = (global.__texDisposed || 0) + 1; } }; }; }   // sin userData (r128)
    return generic(String(k));
} });

const doc = {
    hidden: false, listeners: {},
    createElement: () => ({ style: {}, width: 0, height: 0, setAttribute() {}, appendChild() {}, remove() {},
        addEventListener() {}, getContext: () => generic('ctx') }),
    addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); },
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter(x => x !== f); }
};
const rafQ = []; let rafId = 0;
const win = {
    THREE, document: doc, devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800,
    matchMedia: q => ({ matches: /reduce/.test(q) && win.__reduce }),
    requestAnimationFrame: f => { rafQ.push(f); return ++rafId; },
    cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {},
    ResizeObserver: undefined, IntersectionObserver: undefined, setTimeout, clearTimeout, Math, console
};
win.window = win;
const code = fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'avatar3d.js'), 'utf8');
new Function('window', 'document', 'THREE', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout',
    `return (function(){ ${code} }).call(window);`)
    (win, doc, THREE, win.requestAnimationFrame, win.cancelAnimationFrame, setTimeout, clearTimeout);
const BF = win.BFAvatar;
assert(BF, 'BFAvatar no se definió');

const OPT = {
    hair_style: ['calvo','corto','rapado','largo','cola','afro','mohicano','mono','rizado'],
    beard: ['ninguna','barba','bigote','perilla'], face: ['sonrisa','feliz','serio','guino','sorpresa'],
    build: ['delgado','normal','fuerte'], top: ['camiseta','tank','hoodie'], bottom: ['shorts','largo'],
    accessory: ['ninguno','gafas','gafas_sol','gorra','cinta','audifonos','gorro_navidad'],
    item: ['ninguno','mancuerna','botella','tablet']
};
let n = 0;
// 1) cada valor de cada opción, en todos los encuadres
['head','face','torso','legs','feet','body','hand'].forEach(focus => {
    Object.keys(OPT).forEach(k => OPT[k].forEach(v => {
        const cfg = Object.assign({}, BF.DEFAULTS); cfg[k] = v;
        const url = BF.thumbnail(cfg, focus, 96);
        assert(typeof url === 'string' && url.length > 64, `miniatura vacía ${focus}/${k}=${v}`); n++;
    }));
});
console.log('✔ miniaturas generadas sin errores:', n);

// 2) caché: segunda llamada idéntica no renderiza; claves ignoran lo que no se ve
const r0 = renderers, base = Object.assign({}, BF.DEFAULTS);
const a = BF.thumbnail(base, 'head', 96), b = BF.thumbnail(base, 'head', 96);
assert.strictEqual(a, b, 'la caché debe devolver lo mismo');
assert(BF.thumbnailPeek(base, 'head', 96), 'peek debe encontrar la miniatura');
const k1 = BF.thumbnailKey(Object.assign({}, base, { bottom_color: '#123456' }), 'head', 96);
const k2 = BF.thumbnailKey(base, 'head', 96);
assert.strictEqual(k1, k2, 'bottom_color no se ve en "head": misma clave');
const k3 = BF.thumbnailKey(Object.assign({}, base, { eye_color: '#123456' }), 'head', 96);
assert.notStrictEqual(k3, k2, 'eye_color SÍ se ve en "head": clave distinta');
const k4 = BF.thumbnailKey(Object.assign({}, base, { eye_color: '#123456' }), 'legs', 96);
assert.strictEqual(k4, BF.thumbnailKey(base, 'legs', 96), 'eye_color no se ve en "legs"');
console.log('✔ caché de miniaturas y claves por encuadre');

// 3) instancia viva: animaciones, pausa, reducción de movimiento y dispose
function run(reduce) {
    win.__reduce = reduce;
    const el = { clientWidth: 300, clientHeight: 300, appendChild() {}, removeChild() {}, addEventListener() {}, removeEventListener() {} };
    const av = BF.create(el, BF.DEFAULTS, { drag: true, particles: true, platform: 'ring', reducedMotion: reduce });
    assert(av, 'create devolvió null');
    ['wave','flex','jump','spin','think','sad'].forEach(p => { try { av.play(p); } catch (e) { assert.fail('play ' + p + ': ' + e.message); } });
    for (let i = 0; i < 120 && rafQ.length; i++) { rafQ.shift()(); }
    av.setConfig(Object.assign({}, BF.DEFAULTS, { hair_style: 'afro', accessory: 'gorra', item: 'tablet' }));
    for (let i = 0; i < 30 && rafQ.length; i++) { rafQ.shift()(); }
    assert(av.getConfig().hair_style === 'afro');
    // pestaña oculta → el bucle se detiene solo
    doc.hidden = true; doc.listeners.visibilitychange.forEach(f => f());
    for (let i = 0; i < 5 && rafQ.length; i++) { rafQ.shift()(); }
    assert.strictEqual(rafQ.length, 0, 'con la pestaña oculta no debe quedar un fotograma pendiente');
    doc.hidden = false; doc.listeners.visibilitychange.forEach(f => f());
    assert.strictEqual(rafQ.length, 1, 'al volver debe reanudar exactamente un bucle');
    av.dispose(); rafQ.length = 0;
    assert.strictEqual((doc.listeners.visibilitychange || []).length, 0, 'dispose debe quitar el listener');
}
run(false); run(true);
assert(contextLost >= 2, 'dispose debe liberar el contexto WebGL');
console.log('✔ instancia: animaciones, pausa/reanudación, movimiento reducido y dispose');
console.log('\nTODO OK');
