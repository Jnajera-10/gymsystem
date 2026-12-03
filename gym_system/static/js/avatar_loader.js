/* 🧍 Cargador del personaje 3D — Body-Fit
 *
 *  Carga Three.js y el motor (avatar3d.js) SOLO cuando se necesitan, una sola vez.
 *  Orden de fuentes para Three.js r128:
 *     1) archivo propio  /static/vendor/three/three.min.js   (si existe)
 *     2) cdnjs  (con integridad SRI si está configurada)
 *     3) jsDelivr (respaldo si cdnjs está bloqueado)
 *
 *  Uso:
 *     BFAvatarLoader.ensure().then(function (BFAvatar) { ... }, function () { sin 3D });
 *     BFAvatarLoader.supported()   // ¿WebGL disponible?
 */
(function (global) {
    'use strict';

    var script = document.currentScript;
    var ds = (script && script.dataset) || {};

    var SRC = {
        local:  ds.threeLocal || '',
        cdnjs:  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js',
        jsd:    'https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js'
    };
    var SRI    = ds.threeSri || '';          // SRI del CDN (opcional; ver tools/vendor_three.py)
    var ENGINE = ds.engine || '';

    function loadScript(src, integrity) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src;
            s.async = true;
            if (integrity) { s.integrity = integrity; s.crossOrigin = 'anonymous'; }
            s.onload = function () { resolve(); };
            s.onerror = function () { s.remove(); reject(new Error('No se pudo cargar ' + src)); };
            document.head.appendChild(s);
        });
    }

    function loadThree() {
        if (global.THREE) { return Promise.resolve(); }
        var chain = [];
        if (SRC.local) { chain.push([SRC.local, '']); }
        chain.push([SRC.cdnjs, SRI]);
        chain.push([SRC.jsd, '']);
        return chain.reduce(function (p, item) {
            return p.catch(function () {
                if (global.THREE) { return; }
                return loadScript(item[0], item[1]);
            });
        }, Promise.reject()).then(function () {
            if (!global.THREE) { throw new Error('Three.js no disponible'); }
        });
    }

    /* ¿Puede este equipo dibujar WebGL? (se prueba una sola vez) */
    var gl = null;
    function supported() {
        if (gl !== null) { return gl; }
        try {
            var c = document.createElement('canvas');
            gl = !!(global.WebGLRenderingContext &&
                    (c.getContext('webgl') || c.getContext('experimental-webgl')));
        } catch (e) { gl = false; }
        return gl;
    }

    var pending = null;
    function ensure() {
        if (global.BFAvatar) { return Promise.resolve(global.BFAvatar); }
        if (!supported()) { return Promise.reject(new Error('Sin WebGL')); }
        if (!pending) {
            pending = loadThree()
                .then(function () { return loadScript(ENGINE); })
                .then(function () {
                    if (!global.BFAvatar) { throw new Error('Motor 3D no disponible'); }
                    return global.BFAvatar;
                })
                .catch(function (err) { pending = null; throw err; });   // permite reintentar
        }
        return pending;
    }

    global.BFAvatarLoader = { ensure: ensure, supported: supported };
})(window);
