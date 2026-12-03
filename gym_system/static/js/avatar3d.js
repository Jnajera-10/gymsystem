/* 🧍 Personaje 3D — Body-Fit
 *
 *  Muñeco estilo "chibi" armado 100 % con código (sin archivos de modelo),
 *  usando Three.js r128 (global THREE).
 *
 *  Uso:
 *     var av = BFAvatar.create(contenedor, config, { drag:true, platform:'ring' });
 *     av.setConfig(nuevaConfig);     // reconstruye el muñeco
 *     av.play('wave' | 'flex' | 'jump' | 'spin');
 *     av.dispose();
 *
 *  Si el equipo no soporta WebGL, create() devuelve null y no pasa nada.
 *
 *  Rendimiento:
 *    · texturas del ojo y del logo en caché (se comparten entre reconstrucciones)
 *    · el bucle de dibujo se detiene por completo si el personaje no se ve
 *      (fuera de pantalla o pestaña oculta) y se reanuda solo
 *    · miniaturas en caché (clave = solo lo que se ve en ese encuadre)
 *    · respeta prefers-reduced-motion (sin vaivén, chispas ni seguimiento del puntero)
 */
(function (global) {
    'use strict';

    var T = global.THREE;
    if (!T) { return; }

    var PI = Math.PI;

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    function hexToRgb(h) { var c = new T.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; }
    function toHex(r, g, b) {
        function c(v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }
        return '#' + c(r) + c(g) + c(b);
    }
    function shade(h, f) { var a = hexToRgb(h); return toHex(a[0] * f, a[1] * f, a[2] * f); }
    function mix(h1, h2, t) {
        var a = hexToRgb(h1), b = hexToRgb(h2);
        return toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    }
    /* Color de ribetes (cuello, puños): más oscuro en prendas claras, más claro en oscuras */
    function trim(h) { return luminance(h) > 0.45 ? shade(h, 0.72) : mix(h, '#ffffff', 0.28); }

    /* Los colores se escriben en sRGB (#rrggbb); el renderizador trabaja en lineal.
       Se convierten una sola vez por material, después de construir la escena. */
    function fixColors(obj) {
        obj.traverse(function (o) {
            if (!o.material) { return; }
            (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
                if (m.userData.lin) { return; }
                m.userData.lin = true;
                if (m.color) { m.color.convertSRGBToLinear(); }
                if (m.emissive) { m.emissive.convertSRGBToLinear(); }
                // En Three r128 una Texture no trae `userData`: se crea aquí (ver bug de las texturas de la plataforma)
                if (m.map && !(m.map.userData && m.map.userData.srgb)) {
                    m.map.userData = m.map.userData || {};
                    m.map.userData.srgb = true;
                    m.map.encoding = T.sRGBEncoding;
                    m.map.needsUpdate = true;
                }
            });
        });
    }

    /* Quién proyecta y quién recibe sombra */
    function shadowify(obj) {
        obj.traverse(function (o) {
            if (!o.isMesh) { return; }
            var m = o.material;
            if (m === OUTLINE_MAT || m.isMeshBasicMaterial) { o.castShadow = false; o.receiveShadow = false; return; }
            o.castShadow = true;
            o.receiveShadow = true;
        });
    }

    /* Ojo pintado: iris con degradado, anillo, pupila y brillos */
    function eyeTexture(hex) {
        var cv = document.createElement('canvas');
        cv.width = 128; cv.height = 160;
        var x = cv.getContext('2d');
        var cx = 64, cy = 84;
        var g = x.createRadialGradient(cx, cy + 16, 4, cx, cy, 58);
        g.addColorStop(0, mix(hex, '#ffffff', 0.22));
        g.addColorStop(0.55, hex);
        g.addColorStop(1, shade(hex, 0.5));
        x.fillStyle = g;
        x.beginPath(); x.ellipse(cx, cy, 44, 56, 0, 0, PI * 2); x.fill();
        x.lineWidth = 5; x.strokeStyle = 'rgba(0,0,0,.6)'; x.stroke();
        x.fillStyle = '#08080a';
        x.beginPath(); x.ellipse(cx, cy - 2, 21, 28, 0, 0, PI * 2); x.fill();
        x.fillStyle = 'rgba(255,255,255,.96)';
        x.beginPath(); x.arc(cx + 15, cy - 22, 11, 0, PI * 2); x.fill();
        x.fillStyle = 'rgba(255,255,255,.7)';
        x.beginPath(); x.arc(cx - 16, cy + 21, 5, 0, PI * 2); x.fill();
        return new T.CanvasTexture(cv);
    }

    /* Caché de texturas pintadas (ojo por color, logo por contraste). Se comparten entre
       todos los muñecos y reconstrucciones; por eso disposeTree() no las libera. */
    var TEX = {}, TEX_ORDER = [], TEX_MAX = 24;
    function cachedTexture(key, make) {
        var t = TEX[key];
        if (!t) {
            t = make();
            t.userData = t.userData || {};
            t.userData.shared = true;
            TEX[key] = t;
            TEX_ORDER.push(key);
            if (TEX_ORDER.length > TEX_MAX) {              // el color libre del selector puede generar muchos
                var old = TEX_ORDER.shift();
                if (TEX[old]) { TEX[old].dispose(); delete TEX[old]; }
            }
        }
        return t;
    }
    function logoTexture(light) {
        return cachedTexture('logo:' + (light ? 'l' : 'd'), function () {
            var cv = document.createElement('canvas');
            cv.width = 320; cv.height = 128;
            var cx = cv.getContext('2d');
            cx.clearRect(0, 0, 320, 128);
            cx.fillStyle = light ? '#1b1b1b' : '#ffffff';
            cx.font = '900 54px Arial, Helvetica, sans-serif';
            cx.textAlign = 'center'; cx.textBaseline = 'middle';
            cx.fillText('BODY-FIT', 160, 54);
            cx.fillStyle = light ? '#ff5a2b' : '#ffc107';
            cx.fillRect(70, 92, 180, 8);
            return new T.CanvasTexture(cv);
        });
    }

    /* ── Configuración por defecto de respaldo ─────────────────────────
       La buena viene del servidor (AvatarService.default_config, según el rol);
       esta solo se usa para rellenar campos que falten. ─────────── */
    var DEFAULTS = {
        skin: '#e0ac80',
        hair_style: 'corto', hair_color: '#2b1b12',
        beard: 'ninguna',
        eye_color: '#1b1b1b', face: 'sonrisa',
        build: 'fuerte',
        top: 'camiseta', top_color: '#ff5a2b', logo: true,
        bottom: 'shorts', bottom_color: '#2c3e50',
        shoes_color: '#f5f5f5',
        accessory: 'ninguno', acc_color: '#ff5a2b',
        item: 'ninguno'
    };

    function merge(cfg) {
        var o = {}, k;
        for (k in DEFAULTS) { o[k] = DEFAULTS[k]; }
        if (cfg) { for (k in DEFAULTS) { if (cfg[k] !== undefined && cfg[k] !== null) { o[k] = cfg[k]; } } }
        return o;
    }

    /* ── Utilidades ─────────────────────────────────────────────────── */
    var OUTLINE_MAT = new T.MeshBasicMaterial({ color: 0x1a1210, side: T.BackSide });

    function mat(color, extra) {
        var o = { color: new T.Color(color), roughness: 0.72, metalness: 0.0 };
        if (extra) { for (var k in extra) { o[k] = extra[k]; } }
        return new T.MeshStandardMaterial(o);
    }

    function darker(hex, f) {
        var c = new T.Color(hex);
        c.multiplyScalar(f);
        return c;
    }

    function luminance(hex) {
        var c = new T.Color(hex);
        return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    }

    /* Contorno de caricatura: copia de la malla, invertida y un poco más grande */
    function outline(mesh, t) {
        var g = mesh.geometry;
        if (!g.boundingBox) { g.computeBoundingBox(); }
        var b = g.boundingBox;
        var sx = Math.max(b.max.x - b.min.x, 0.001);
        var sy = Math.max(b.max.y - b.min.y, 0.001);
        var sz = Math.max(b.max.z - b.min.z, 0.001);
        var cx = (b.max.x + b.min.x) / 2, cy = (b.max.y + b.min.y) / 2, cz = (b.max.z + b.min.z) / 2;
        var kx = 1 + 2 * t / sx, ky = 1 + 2 * t / sy, kz = 1 + 2 * t / sz;
        var o = new T.Mesh(g, OUTLINE_MAT);
        o.scale.set(kx, ky, kz);
        o.position.set(cx * (1 - kx), cy * (1 - ky), cz * (1 - kz));
        mesh.add(o);
        return mesh;
    }

    function ellipsoid(rx, ry, rz, material, seg) {
        var m = new T.Mesh(new T.SphereGeometry(1, seg || 28, Math.round((seg || 28) * 0.7)), material);
        m.scale.set(rx, ry, rz);
        return m;
    }

    function cyl(rTop, rBot, h, material, seg) {
        return new T.Mesh(new T.CylinderGeometry(rTop, rBot, h, seg || 20), material);
    }

    function rng(seed) {                       // pseudo-aleatorio repetible (para los rizos)
        var a = seed >>> 0;
        return function () {
            a |= 0; a = a + 0x6D2B79F5 | 0;
            var t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
            return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    var HEAD_R = 0.62;

    /* Coloca y orienta una pieza sobre la superficie de la cabeza (x, y relativos al centro) */
    function onHead(mesh, x, y, off) {
        var z = Math.sqrt(Math.max(HEAD_R * HEAD_R - x * x - y * y, 0.0001)) + (off || 0);
        mesh.position.set(x, y, z);
        mesh.rotation.order = 'YXZ';
        mesh.rotation.y = Math.asin(Math.max(-1, Math.min(1, x / HEAD_R)));
        mesh.rotation.x = -Math.asin(Math.max(-1, Math.min(1, y / HEAD_R)));
        return mesh;
    }

    /* ══════════════════════════════════════════════════════════════════
       CONSTRUCCIÓN DEL MUÑECO
       ══════════════════════════════════════════════════════════════════ */
    var BUILD = {
        delgado: { w: 0.88, a: 0.86, l: 0.9 },
        normal:  { w: 1.00, a: 1.00, l: 1.0 },
        fuerte:  { w: 1.18, a: 1.32, l: 1.08 }
    };

    function buildCharacter(cfg) {
        var B = BUILD[cfg.build] || BUILD.normal;
        var skinMat  = mat(cfg.skin, { roughness: 0.6, emissive: new T.Color(cfg.skin).multiplyScalar(0.1) });
        var topMat   = mat(cfg.top_color);
        var botMat   = mat(cfg.bottom_color);
        var shoeMat  = mat(cfg.shoes_color);
        var hairMat  = mat(cfg.hair_color, { roughness: 0.42, metalness: 0.08 });
        var accMat   = mat(cfg.acc_color, { roughness: 0.5 });

        var root = new T.Group();
        var body = new T.Group();            // sube y baja al respirar
        root.add(body);
        var parts = {};

        /* ── Torso y pelvis ── */
        var torsoY = 1.25;
        var torso = outline(ellipsoid(0.40 * B.w, 0.50, 0.29 * (0.9 + 0.1 * B.w), topMat), 0.02);
        torso.position.y = torsoY;
        body.add(torso);
        parts.torso = torso;

        var pelvis = outline(ellipsoid(0.37 * B.w, 0.24, 0.27 * (0.9 + 0.1 * B.w), botMat), 0.02);
        pelvis.position.y = 0.80;
        body.add(pelvis);

        // Logo BODY-FIT en el pecho (decal curvo sobre el torso)
        if (cfg.logo) {
            var tex = logoTexture(luminance(cfg.top_color) > 0.55);
            var decal = new T.Mesh(
                new T.SphereGeometry(1, 24, 12, PI / 2 - 0.62, 1.24, 1.17, 0.40),
                new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false,
                                          polygonOffset: true, polygonOffsetFactor: -2 })
            );
            decal.scale.set(0.40 * B.w * 1.012, 0.50 * 1.012, 0.29 * (0.9 + 0.1 * B.w) * 1.012);
            decal.position.y = torsoY;
            body.add(decal);
        }

        /* Radio (x, z) del tronco/pelvis a una altura: sirve para pegar bandas y detalles */
        var TXr = 0.40 * B.w, TZr = 0.29 * (0.9 + 0.1 * B.w);
        function bodyR(y) {
            var a = (y - torsoY) / 0.50, b = (y - 0.80) / 0.24, rx = 0.01, rz = 0.01, f;
            if (Math.abs(a) < 1) { f = Math.sqrt(1 - a * a); rx = TXr * f; rz = TZr * f; }
            if (Math.abs(b) < 1) {
                f = Math.sqrt(1 - b * b);
                rx = Math.max(rx, 0.37 * B.w * f);
                rz = Math.max(rz, 0.27 * (0.9 + 0.1 * B.w) * f);
            }
            return { x: rx, z: rz };
        }
        function band(y, h, color, grow) {
            var r = bodyR(y);
            var m = new T.Mesh(new T.CylinderGeometry(1, 1, h, 40, 1, true),
                               mat(color, { side: T.DoubleSide, roughness: 0.6 }));
            m.scale.set(r.x + grow, 1, r.z + grow);
            m.position.y = y;
            return m;
        }
        var trimHex = trim(cfg.top_color);

        if (cfg.top !== 'hoodie') {
            // Cinturón con hebilla (también tapa la unión camisa/pantalón)
            body.add(band(0.93, 0.075, '#17171b', 0.013));
            var buckle = new T.Mesh(new T.BoxGeometry(0.1, 0.068, 0.022),
                new T.MeshStandardMaterial({ color: 0xd9b24c, roughness: 0.3, metalness: 0.85 }));
            buckle.position.set(0, 0.93, bodyR(0.93).z + 0.017);
            body.add(buckle);
            // Pectorales marcados bajo la tela
            if (cfg.build !== 'delgado') {
                var pk = cfg.build === 'fuerte' ? 1 : 0.8;
                var pz = bodyR(1.53).z;
                [-1, 1].forEach(function (s) {
                    var pec = ellipsoid(0.155 * B.w * pk, 0.1 * pk, 0.075 * pk, topMat, 18);
                    pec.position.set(s * 0.155 * B.w, 1.53, pz - 0.012);
                    pec.rotation.x = -0.12;
                    body.add(pec);
                });
            }
        } else {
            // Buzo: dobladillo, bolsillo canguro y cordones
            body.add(band(0.93, 0.07, trimHex, 0.016));
            var pocket = ellipsoid(0.24 * B.w, 0.1, 0.035, mat(shade(cfg.top_color, 0.9)), 16);
            pocket.position.set(0, 1.04, bodyR(1.04).z - 0.004);
            pocket.rotation.x = -0.1;
            body.add(pocket);
            [-1, 1].forEach(function (s) {
                var cord = cyl(0.011, 0.011, 0.17, mat('#f2f2f2'), 8);
                cord.position.set(s * 0.07, 1.6, bodyR(1.6).z + 0.01);
                body.add(cord);
                var tip = cyl(0.016, 0.016, 0.03, mat('#222'), 8);
                tip.position.set(s * 0.07, 1.505, bodyR(1.6).z + 0.01);
                body.add(tip);
            });
        }

        // Cuello de la camiseta
        if (cfg.top === 'camiseta') {
            var collar = new T.Mesh(new T.TorusGeometry(0.15, 0.03, 10, 28), mat(trimHex, { roughness: 0.7 }));
            collar.rotation.x = PI / 2;
            collar.scale.y = 0.85;
            collar.position.set(0, 1.735, 0.012);
            body.add(collar);
        }

        // Capucha del hoodie
        if (cfg.top === 'hoodie') {
            var hood = ellipsoid(0.30 * B.w, 0.17, 0.15, topMat);
            hood.position.set(0, 1.70, -0.20);
            body.add(hood);
        }

        // Cuello
        var neck = cyl(0.12, 0.13, 0.2, skinMat, 14);
        neck.position.y = 1.72;
        body.add(neck);

        /* ── Cabeza ── */
        var head = new T.Group();
        head.position.y = 2.30;
        body.add(head);
        parts.head = head;

        var skull = outline(new T.Mesh(new T.SphereGeometry(HEAD_R, 36, 26), skinMat), 0.022);
        head.add(skull);

        // Orejas
        [-1, 1].forEach(function (s) {
            var ear = ellipsoid(0.07, 0.11, 0.09, skinMat, 14);
            ear.position.set(s * 0.605, -0.02, 0);
            head.add(ear);
        });

        // Nariz
        var nose = ellipsoid(0.05, 0.045, 0.045, new T.MeshStandardMaterial({ color: darker(cfg.skin, 0.93), roughness: 0.8 }), 12);
        onHead(nose, 0, -0.07, 0.0);
        head.add(nose);

        // Mejillas
        [-1, 1].forEach(function (s) {
            var ch = new T.Mesh(new T.CircleGeometry(0.075, 16),
                new T.MeshBasicMaterial({ color: 0xff7b7b, transparent: true, opacity: 0.32, depthWrite: false }));
            onHead(ch, s * 0.34, -0.1, 0.004);
            head.add(ch);
        });

        /* Ojos: esclera + iris pintado + línea de párpado */
        var eyes = [];
        var eyeGroup = new T.Group();
        head.add(eyeGroup);
        var scleraMat = new T.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.3 });
        var lidMat = new T.MeshBasicMaterial({ color: 0x1b1210 });
        [-1, 1].forEach(function (s) {
            var closed = (cfg.face === 'guino' && s === 1) || false;
            var g = new T.Group();
            if (closed) {
                var arc = new T.Mesh(new T.TorusGeometry(0.07, 0.018, 6, 14, PI), lidMat);
                g.add(arc);
            } else {
                var big = cfg.face === 'sorpresa' ? 1.18 : 1;
                g.add(ellipsoid(0.085 * big, 0.105 * big, 0.04, scleraMat, 20));
                var iris = new T.Mesh(new T.PlaneGeometry(0.17 * big, 0.2125 * big),
                    new T.MeshBasicMaterial({ map: cachedTexture('eye:' + String(cfg.eye_color).toLowerCase(), function () { return eyeTexture(cfg.eye_color); }), transparent: true, depthWrite: false }));
                iris.position.z = 0.0415;
                g.add(iris);
                var lid = new T.Mesh(new T.TorusGeometry(0.088 * big, 0.012, 6, 16, PI), lidMat);
                lid.scale.y = 1.18;
                lid.position.set(0, 0.012, 0.03);
                g.add(lid);
            }
            onHead(g, s * 0.21, 0.04, 0.0);
            eyeGroup.add(g);
            eyes.push({ g: g, closed: closed });
        });
        parts.eyes = eyes;

        // Cejas
        var browMat = new T.MeshBasicMaterial({ color: darker(cfg.hair_color, 0.75) });
        [-1, 1].forEach(function (s) {
            var br = new T.Mesh(new T.BoxGeometry(0.13, 0.03, 0.025), browMat);
            onHead(br, s * 0.21, cfg.face === 'sorpresa' ? 0.27 : 0.21, 0.012);
            br.rotation.z = (cfg.face === 'serio' ? -s * 0.18 : s * 0.1);
            head.add(br);
        });

        // Boca
        var mOff = 0.006;
        var mouth;
        if (cfg.face === 'feliz') {
            mouth = new T.Group();
            var opening = new T.Mesh(new T.CircleGeometry(0.13, 20, PI, PI),
                new T.MeshBasicMaterial({ color: 0x4a0f0f, side: T.DoubleSide }));
            mouth.add(opening);
            var tongue = new T.Mesh(new T.CircleGeometry(0.06, 14, PI, PI),
                new T.MeshBasicMaterial({ color: 0xff7a8a }));
            tongue.position.set(0, -0.07, 0.002);
            mouth.add(tongue);
            var teeth = new T.Mesh(new T.PlaneGeometry(0.2, 0.035),
                new T.MeshBasicMaterial({ color: 0xffffff }));
            teeth.position.set(0, -0.016, 0.003);
            mouth.add(teeth);
        } else if (cfg.face === 'serio') {
            mouth = new T.Mesh(new T.BoxGeometry(0.15, 0.02, 0.02), new T.MeshBasicMaterial({ color: 0x2b1b1b }));
        } else if (cfg.face === 'sorpresa') {
            mouth = new T.Mesh(new T.CircleGeometry(0.05, 16), new T.MeshBasicMaterial({ color: 0x4a0f0f }));
        } else {                                 // sonrisa / guiño
            mouth = new T.Mesh(new T.TorusGeometry(0.115, 0.017, 6, 20, PI), new T.MeshBasicMaterial({ color: 0x3b1b1b }));
            mouth.rotation.z = PI;
        }
        var mz = mouth.rotation.z;
        onHead(mouth, 0, -0.22, mOff);
        if (cfg.face === 'sonrisa' || cfg.face === 'guino') { mouth.rotation.z = PI; } else { mouth.rotation.z = mz; }
        head.add(mouth);

        /* Barba / bigote / perilla: modeladas por piezas, la boca queda libre */
        var beardMat  = mat(cfg.hair_color, { roughness: 0.85 });
        var beardMat2 = mat(shade(cfg.hair_color, 0.86), { roughness: 0.9 });
        function bp(x, y, off, rx, ry, rz, rot, m) {
            var e = ellipsoid(rx, ry, rz, m || beardMat, 14);
            onHead(e, x, y, off);
            if (rot) { e.rotation.z += rot; }
            head.add(e);
            return e;
        }
        if (cfg.beard === 'barba') {
            bp(0, -0.47, 0.0, 0.21, 0.15, 0.11);                                   // mentón
            [-1, 1].forEach(function (s) {
                bp(s * 0.17, -0.42, 0.0, 0.14, 0.13, 0.09, s * 0.35, beardMat2);   // mandíbula
                bp(s * 0.32, -0.33, 0.0, 0.13, 0.17, 0.085, s * 0.45);             // mejilla baja
                bp(s * 0.44, -0.18, 0.0, 0.085, 0.2, 0.075, s * 0.18, beardMat2);  // patilla
                bp(s * 0.22, -0.26, 0.0, 0.075, 0.07, 0.06, 0, beardMat2);         // junto a la boca
                bp(s * 0.075, -0.13, 0.012, 0.09, 0.036, 0.045, -s * 0.22);        // bigote
                bp(s * 0.15, -0.155, 0.006, 0.045, 0.03, 0.035, -s * 0.7);
            });
        } else if (cfg.beard === 'bigote') {
            [-1, 1].forEach(function (s) {
                bp(s * 0.075, -0.13, 0.012, 0.09, 0.036, 0.045, -s * 0.22);
                bp(s * 0.15, -0.155, 0.006, 0.045, 0.03, 0.035, -s * 0.7);
            });
        } else if (cfg.beard === 'perilla') {
            bp(0, -0.47, 0.0, 0.09, 0.13, 0.07);                                    // perilla
            bp(0, -0.385, 0.0, 0.035, 0.03, 0.03, 0, beardMat2);                    // pera bajo el labio
        }

        /* ── Cabello ── */
        buildHair(head, cfg.hair_style, hairMat);

        /* ── Accesorios de cabeza ── */
        buildAccessory(head, cfg, accMat, hairMat);

        /* ── Brazos ── */
        var armY = 1.52, armX = 0.36 * B.w + 0.08;
        var armRad = 0.085 * B.a, sleeveRad = 0.108 * B.a;
        var arms = {};
        [-1, 1].forEach(function (s) {
            var shoulder = new T.Group();
            shoulder.position.set(s * armX, armY, 0);
            body.add(shoulder);

            // Hombro (bola de tela o piel)
            var shMat = (cfg.top === 'tank') ? skinMat : topMat;
            var sh = ellipsoid(0.125 * B.a, 0.125 * B.a, 0.125 * B.a, shMat, 16);
            shoulder.add(sh);

            var upper = new T.Group();
            shoulder.add(upper);
            var upperLen = 0.30;
            var armMesh = outline(cyl(armRad, armRad * 0.95, upperLen, skinMat, 14), 0.014);
            armMesh.position.y = -upperLen / 2;
            upper.add(armMesh);

            if (cfg.top === 'camiseta') {
                var sl = cyl(sleeveRad, sleeveRad * 1.04, 0.19, topMat, 14);
                sl.position.y = -0.11;
                upper.add(sl);
                var hem = cyl(sleeveRad * 1.06, sleeveRad * 1.07, 0.03, mat(trimHex, { roughness: 0.7 }), 14);
                hem.position.y = -0.2;
                upper.add(hem);
            } else if (cfg.top === 'hoodie') {
                var sl2 = cyl(sleeveRad, sleeveRad * 1.02, upperLen, topMat, 14);
                sl2.position.y = -upperLen / 2;
                upper.add(sl2);
            }

            var elbow = new T.Group();
            elbow.position.y = -upperLen;
            upper.add(elbow);
            var foreLen = 0.27;
            var fore = outline(cyl(armRad * 0.95, armRad * 0.82, foreLen, skinMat, 14), 0.014);
            fore.position.y = -foreLen / 2;
            elbow.add(fore);
            var elbowBall = new T.Mesh(new T.SphereGeometry(armRad * 0.98, 12, 10), skinMat);
            elbow.add(elbowBall);
            if (cfg.top === 'hoodie') {
                var sl3 = cyl(sleeveRad * 0.98, sleeveRad * 0.9, foreLen * 0.85, topMat, 14);
                sl3.position.y = -foreLen * 0.45;
                elbow.add(sl3);
                var cuff = cyl(sleeveRad * 0.88, sleeveRad * 0.88, 0.04, topMat, 14);
                cuff.position.y = -foreLen + 0.02;
                elbow.add(cuff);
                var eb2 = new T.Mesh(new T.SphereGeometry(sleeveRad * 0.99, 12, 10), topMat);
                elbow.add(eb2);
            }

            var hand = new T.Group();
            hand.position.y = -foreLen - 0.02;
            elbow.add(hand);
            var fist = outline(ellipsoid(0.1 * B.a, 0.105 * B.a, 0.1 * B.a, skinMat, 14), 0.012);
            hand.add(fist);
            var thumb = ellipsoid(0.035, 0.05, 0.035, skinMat, 8);
            thumb.position.set(-s * 0.075, 0.015, 0.045);
            hand.add(thumb);

            arms[s === 1 ? 'L' : 'R'] = { shoulder: shoulder, upper: upper, elbow: elbow, hand: hand, side: s };
        });
        parts.arms = arms;

        // Objeto en la mano derecha del personaje (lado izquierdo de la pantalla)
        buildItem(arms.R.hand, cfg.item);

        /* ── Piernas ── */
        var hipX = 0.155 * B.w, hipY = 0.76;
        var legs = [];
        [-1, 1].forEach(function (s) {
            var leg = new T.Group();
            leg.position.set(s * hipX, hipY, 0);
            body.add(leg);

            var legR = 0.105 * B.l;
            var legLen = 0.60;
            // Pierna completa (piel)
            var lm = outline(cyl(legR, legR * 0.82, legLen, skinMat, 14), 0.015);
            lm.position.y = -legLen / 2;
            leg.add(lm);

            // Tela del pantalón
            if (cfg.bottom === 'largo') {
                var pl = cyl(legR * 1.12, legR * 0.98, legLen * 0.96, botMat, 16);
                pl.position.y = -legLen * 0.48;
                leg.add(pl);
            } else {
                var ps = cyl(legR * 1.18, legR * 1.1, 0.30, botMat, 16);
                ps.position.y = -0.15;
                leg.add(ps);
            }

            // Zapato
            var shoe = outline(ellipsoid(0.135 * B.l, 0.085, 0.21, shoeMat, 18), 0.014);
            shoe.position.set(0, -legLen - 0.065, 0.055);
            leg.add(shoe);
            var sole = ellipsoid(0.14 * B.l, 0.022, 0.215, mat('#1b1b1b'), 14);
            sole.position.set(0, -legLen - 0.135, 0.055);
            leg.add(sole);
            var sock = cyl(legR * 0.95, legR * 0.9, 0.12, mat('#f2f2f2'), 14);
            sock.position.y = -legLen + 0.03;
            leg.add(sock);
            var toe = ellipsoid(0.125 * B.l, 0.06, 0.1, mat(shade(cfg.shoes_color, 0.86)), 14);
            toe.position.set(0, -legLen - 0.088, 0.17);
            leg.add(toe);
            [0.1, 0.14, 0.18].forEach(function (zz, li) {
                var lace = new T.Mesh(new T.BoxGeometry(0.09, 0.012, 0.018), mat('#ffffff'));
                lace.position.set(0, -legLen - 0.062 - li * 0.007, zz);
                lace.rotation.x = 0.15 + li * 0.12;
                leg.add(lace);
            });
            [-1, 1].forEach(function (sd) {
                var stripe = ellipsoid(0.012, 0.04, 0.11, accMat, 10);
                stripe.position.set(sd * 0.132 * B.l, -legLen - 0.065, 0.04);
                leg.add(stripe);
            });

            legs.push(leg);
        });
        parts.legs = legs;

        parts.body = body;
        return { root: root, parts: parts };
    }

    /* ── Cabello ───────────────────────────────────────────────────── */
    function hairCap(r, theta, tilt, material) {
        var m = new T.Mesh(new T.SphereGeometry(r, 36, 22, 0, PI * 2, 0, theta), material);
        m.rotation.x = -tilt;
        outline(m, 0.014);
        return m;
    }

    function buildHair(head, style, hairMat) {
        var g = new T.Group();
        head.add(g);
        var i, m;

        switch (style) {
            case 'calvo':
                break;

            case 'corto':
                g.add(hairCap(0.66, 0.47 * PI, 0.42, hairMat));
                // flequillo
                m = ellipsoid(0.34, 0.1, 0.16, hairMat, 14);
                m.position.set(0.1, 0.36, 0.47); m.rotation.set(-0.5, 0, -0.25);
                g.add(m);
                break;

            case 'rapado':
                g.add(hairCap(0.635, 0.44 * PI, 0.34, hairMat));
                break;

            case 'largo':
                g.add(hairCap(0.665, 0.5 * PI, 0.5, hairMat));
                m = ellipsoid(0.56, 0.95, 0.3, hairMat, 20);
                m.position.set(0, -0.42, -0.33);
                g.add(m);
                [-1, 1].forEach(function (s) {
                    var side = ellipsoid(0.12, 0.55, 0.2, hairMat, 14);
                    side.position.set(s * 0.52, -0.2, -0.02);
                    g.add(side);
                });
                m = ellipsoid(0.36, 0.09, 0.14, hairMat, 14);
                m.position.set(-0.08, 0.38, 0.47); m.rotation.set(-0.5, 0, 0.3);
                g.add(m);
                break;

            case 'cola':
                g.add(hairCap(0.66, 0.47 * PI, 0.45, hairMat));
                m = ellipsoid(0.11, 0.11, 0.11, mat('#c62828'), 12);
                m.position.set(0, 0.16, -0.66);
                g.add(m);
                m = new T.Mesh(new T.ConeGeometry(0.15, 0.7, 14), hairMat);
                m.position.set(0, -0.2, -0.78); m.rotation.x = PI - 0.25;
                outline(m, 0.012);
                g.add(m);
                break;

            case 'afro':
                g.add(hairCap(0.74, 0.5 * PI, 0.42, hairMat));
                var rn = rng(11);
                for (i = 0; i < 34; i++) {
                    var th2 = 0.08 + rn() * 0.5 * PI;
                    var ph2 = rn() * PI * 2;
                    var R2 = 0.76;
                    var px = R2 * Math.sin(th2) * Math.cos(ph2);
                    var py = R2 * Math.cos(th2) + 0.02;
                    var pz = R2 * Math.sin(th2) * Math.sin(ph2) - 0.1;
                    if (pz > 0.18 && py < 0.4) { continue; }          // no tapar la cara
                    var puff = outline(new T.Mesh(new T.SphereGeometry(0.2 + rn() * 0.07, 12, 10), hairMat), 0.012);
                    puff.position.set(px, py, pz);
                    g.add(puff);
                }
                break;

            case 'mohicano':
                g.add(hairCap(0.635, 0.4 * PI, 0.3, mat(darker(hairMat.color, 0.8).getStyle())));
                for (i = 0; i < 7; i++) {
                    var a = -1.25 + i * 0.29;
                    var sp = new T.Mesh(new T.ConeGeometry(0.085, 0.34 - Math.abs(a) * 0.08, 10), hairMat);
                    sp.position.set(0, Math.cos(a) * 0.68, Math.sin(a) * 0.68);
                    sp.rotation.x = a;
                    g.add(sp);
                }
                break;

            case 'mono':
                g.add(hairCap(0.66, 0.47 * PI, 0.42, hairMat));
                m = outline(new T.Mesh(new T.SphereGeometry(0.24, 20, 16), hairMat), 0.014);
                m.position.set(0, 0.72, -0.08);
                g.add(m);
                m = new T.Mesh(new T.TorusGeometry(0.2, 0.03, 8, 20), mat('#c62828'));
                m.position.set(0, 0.56, -0.06); m.rotation.x = PI / 2;
                g.add(m);
                break;

            case 'rizado':
                g.add(hairCap(0.64, 0.45 * PI, 0.35, hairMat));
                var rnd = rng(7);
                for (i = 0; i < 26; i++) {
                    var th = 0.1 + rnd() * 0.46 * PI;            // desde la coronilla hacia abajo
                    var ph = rnd() * PI * 2;
                    var rr = 0.66;
                    var cx = rr * Math.sin(th) * Math.cos(ph);
                    var cy = rr * Math.cos(th);
                    var cz = rr * Math.sin(th) * Math.sin(ph);
                    // evitar la cara (frente baja)
                    if (cz > 0.22 && cy < 0.3) { continue; }
                    var curl = outline(new T.Mesh(new T.SphereGeometry(0.13 + rnd() * 0.04, 12, 10), hairMat), 0.01);
                    curl.position.set(cx, cy, cz);
                    g.add(curl);
                }
                break;
        }
    }

    /* ── Accesorios de cabeza ──────────────────────────────────────── */
    function buildAccessory(head, cfg, accMat, hairMat) {
        var acc = cfg.accessory, m, i;
        if (acc === 'ninguno') { return; }
        var dark = new T.MeshStandardMaterial({ color: 0x15151a, roughness: 0.4, metalness: 0.3 });

        if (acc === 'gafas' || acc === 'gafas_sol') {
            var frame = mat(cfg.acc_color, { roughness: 0.3 });     // el marco toma el color elegido
            [-1, 1].forEach(function (s) {
                var ring = new T.Mesh(new T.TorusGeometry(0.125, 0.02, 8, 26), frame);
                onHead(ring, s * 0.21, 0.04, 0.04);
                head.add(ring);
                if (acc === 'gafas_sol') {
                    var lens = new T.Mesh(new T.CircleGeometry(0.125, 26),
                        new T.MeshBasicMaterial({ color: 0x0b0b10 }));          // lente opaco
                    onHead(lens, s * 0.21, 0.04, 0.043);
                    head.add(lens);
                    var glint = new T.Mesh(new T.PlaneGeometry(0.03, 0.12),
                        new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }));
                    onHead(glint, s * 0.21 - 0.035, 0.07, 0.046);
                    glint.rotation.z = -0.5;
                    head.add(glint);
                } else {
                    var glass = new T.Mesh(new T.CircleGeometry(0.12, 26),
                        new T.MeshBasicMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.16, depthWrite: false }));
                    onHead(glass, s * 0.21, 0.04, 0.036);
                    head.add(glass);
                }
                var temple = new T.Mesh(new T.BoxGeometry(0.018, 0.018, 0.62), frame);
                temple.position.set(s * 0.46, 0.05, 0.28);
                temple.rotation.y = -s * 0.47;
                head.add(temple);
            });
            var bridge = new T.Mesh(new T.BoxGeometry(0.1, 0.02, 0.02), frame);
            bridge.position.set(0, 0.06, 0.62);
            head.add(bridge);
        }

        if (acc === 'gorra') {
            var dome = new T.Mesh(new T.SphereGeometry(0.665, 32, 18, 0, PI * 2, 0, PI / 2), accMat);
            dome.scale.set(1, 0.74, 1.04);
            dome.position.y = 0.27;
            dome.rotation.x = -0.14;
            outline(dome, 0.014);
            head.add(dome);
            var visor = new T.Mesh(new T.CylinderGeometry(0.52, 0.52, 0.035, 28, 1, false, -PI / 2.15, PI / 1.08), accMat);
            visor.position.set(0, 0.27, 0.28);
            visor.rotation.x = 0.14;
            outline(visor, 0.01);
            head.add(visor);
            var btn = new T.Mesh(new T.SphereGeometry(0.05, 10, 8), mat('#ffffff'));
            btn.position.set(0, 0.75, -0.06);
            head.add(btn);
        }

        if (acc === 'cinta') {
            var band = new T.Mesh(new T.TorusGeometry(0.575, 0.05, 10, 36), accMat);
            band.position.y = 0.3;
            band.rotation.x = PI / 2 + 0.1;
            outline(band, 0.008);
            head.add(band);
        }

        if (acc === 'audifonos') {
            var arc = new T.Mesh(new T.TorusGeometry(0.675, 0.036, 8, 32, PI), dark);
            arc.position.y = 0.0;
            head.add(arc);
            [-1, 1].forEach(function (s) {
                var cup = new T.Mesh(new T.CylinderGeometry(0.17, 0.17, 0.11, 22), accMat);
                cup.rotation.z = PI / 2;
                cup.position.set(s * 0.66, 0.0, 0);
                outline(cup, 0.01);
                head.add(cup);
                var pad = new T.Mesh(new T.CylinderGeometry(0.14, 0.14, 0.04, 20), dark);
                pad.rotation.z = PI / 2;
                pad.position.set(s * 0.605, 0.0, 0);
                head.add(pad);
            });
        }

        if (acc === 'gorro_navidad') {
            addSantaHat(head);
        }
    }

    function addSantaHat(head) {
        var red = mat('#d62d2d', { roughness: 0.8 }), white = mat('#ffffff', { roughness: 0.95 });
        // Todo el gorro se inclina un poco hacia atrás, apoyado sobre la frente
        var hat = new T.Group();
        hat.rotation.x = -0.12;
        head.add(hat);

        // Ribete: abraza la cabeza por encima de las cejas
        var trim = outline(new T.Mesh(new T.TorusGeometry(0.6, 0.085, 14, 40), white), 0.01);
        trim.rotation.x = PI / 2;
        trim.position.y = 0.33;
        hat.add(trim);

        // Tramo 1: cono truncado más ancho que la cabeza (la cubre entera)
        var seg1 = new T.Group();
        seg1.position.y = 0.33;
        seg1.rotation.x = -0.25;
        hat.add(seg1);
        var c1 = outline(new T.Mesh(new T.CylinderGeometry(0.3, 0.62, 0.6, 32), red), 0.012);
        c1.position.y = 0.3;
        seg1.add(c1);

        // Tramo 2: la punta se dobla hacia atrás, con el pompón al final
        var seg2 = new T.Group();
        seg2.position.y = 0.6;
        seg2.rotation.x = -0.75;
        seg1.add(seg2);
        var c2 = outline(new T.Mesh(new T.ConeGeometry(0.3, 0.55, 28), red), 0.012);
        c2.position.y = 0.275;
        seg2.add(c2);
        var pom = outline(new T.Mesh(new T.SphereGeometry(0.12, 16, 14), white), 0.01);
        pom.position.y = 0.56;
        seg2.add(pom);
    }

    /* ── Objeto en la mano ─────────────────────────────────────────── */
    function buildItem(hand, item) {
        if (!item || item === 'ninguno') { return; }
        var g = new T.Group();
        var metal = new T.MeshStandardMaterial({ color: 0x8a8f98, roughness: 0.35, metalness: 0.7 });
        var plate = new T.MeshStandardMaterial({ color: 0x222226, roughness: 0.5, metalness: 0.3 });

        if (item === 'mancuerna') {
            var bar = cyl(0.03, 0.03, 0.5, metal, 12);
            bar.rotation.z = PI / 2;
            g.add(bar);
            [-1, 1].forEach(function (s) {
                var p1 = cyl(0.13, 0.13, 0.06, plate, 18); p1.rotation.z = PI / 2; p1.position.x = s * 0.17; g.add(p1);
                var p2 = cyl(0.1, 0.1, 0.05, plate, 18);  p2.rotation.z = PI / 2; p2.position.x = s * 0.23; g.add(p2);
            });
            g.rotation.y = 0.5;
            g.position.set(0, -0.01, 0);
        } else if (item === 'botella') {
            var bt = new T.Mesh(new T.CylinderGeometry(0.06, 0.06, 0.26, 14),
                new T.MeshStandardMaterial({ color: 0x46b8ff, roughness: 0.2, transparent: true, opacity: 0.8 }));
            bt.position.y = 0.04;
            g.add(bt);
            var cap = cyl(0.04, 0.04, 0.05, mat('#ff5a2b'), 12);
            cap.position.y = 0.19;
            g.add(cap);
            var lab = cyl(0.062, 0.062, 0.08, mat('#ffffff'), 14);
            lab.position.y = 0.03;
            g.add(lab);
        } else if (item === 'tablet') {
            var tb = new T.Mesh(new T.BoxGeometry(0.34, 0.44, 0.035), new T.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.4 }));
            g.add(tb);
            var scr = new T.Mesh(new T.PlaneGeometry(0.3, 0.38), new T.MeshBasicMaterial({ color: 0x35c0ff }));
            scr.position.z = 0.019;
            g.add(scr);
            var bars = new T.Mesh(new T.PlaneGeometry(0.2, 0.03), new T.MeshBasicMaterial({ color: 0xffffff }));
            bars.position.set(0, 0.1, 0.02);
            g.add(bars);
            var bars2 = bars.clone(); bars2.position.y = 0.02; bars2.scale.x = 0.7; g.add(bars2);
            g.position.set(0.05, -0.02, 0.1);
            g.rotation.set(0.1, -0.5, 0.1);
        }
        hand.add(g);
    }

    /* ── Liberar memoria ───────────────────────────────────────────── */
    function disposeTree(obj) {
        obj.traverse(function (o) {
            if (o.geometry && o.geometry !== undefined) { o.geometry.dispose(); }
            if (o.material) {
                var list = Array.isArray(o.material) ? o.material : [o.material];
                list.forEach(function (m) {
                    if (m === OUTLINE_MAT) { return; }
                    if (m.map && !(m.map.userData && m.map.userData.shared)) { m.map.dispose(); }
                    m.dispose();
                });
            }
        });
    }

    /* ══════════════════════════════════════════════════════════════════
       ESCENA + ANIMACIÓN
       ══════════════════════════════════════════════════════════════════ */
    function create(container, config, opts) {
        opts = opts || {};
        var renderer;
        try {
            renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserve });
        } catch (e) {
            return null;
        }
        renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 2));
        renderer.setClearColor(0x000000, 0);
        renderer.outputEncoding = T.sRGBEncoding;
        renderer.toneMapping = T.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
        var useShadows = opts.shadows !== false;
        if (useShadows) {
            renderer.shadowMap.enabled = true;
            renderer.shadowMap.type = T.PCFSoftShadowMap;
        }
        var canvas = renderer.domElement;
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.display = 'block';
        canvas.style.touchAction = opts.drag ? 'none' : 'auto';
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', opts.label || 'Personaje 3D');
        container.appendChild(canvas);

        // prefers-reduced-motion: sin vaivén ni chispas ni seguimiento del puntero
        var calm = opts.reducedMotion !== undefined ? !!opts.reducedMotion
                 : !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
        var sway = calm ? 0 : 1;

        var scene = new T.Scene();
        var camera = new T.PerspectiveCamera(opts.fov || 30, 1, 0.1, 100);
        var camDist = opts.distance || 8.6;   // 8.6 = encuadre normal
        var lookY = opts.lookY !== undefined ? opts.lookY : 1.48;
        var camOffY = (opts.camY !== undefined ? opts.camY : 1.55) - lookY;
        var view = { zoom: 1, tzoom: 1, pitch: 0, tpitch: 0, panY: 0, dist: camDist };
        function placeCamera() {
            var d = view.dist * view.zoom;
            camera.position.set(0,
                lookY + view.panY + camOffY * view.zoom + Math.sin(view.pitch) * d,
                Math.cos(view.pitch) * d);
            camera.lookAt(0, lookY + view.panY, 0);
        }
        placeCamera();

        // Luces: ambiente + principal con sombra + contraluz cálido + relleno frío
        scene.add(new T.HemisphereLight(0xdfe6ff, 0x4a4256, 0.62));
        var key = new T.DirectionalLight(0xfff0dd, 1.05);
        key.position.set(3.2, 6, 5);
        if (useShadows) {
            var ms = opts.drag ? 2048 : 1024;
            key.castShadow = true;
            key.shadow.mapSize.set(ms, ms);
            var sc = key.shadow.camera;
            sc.left = -3; sc.right = 3; sc.top = 4; sc.bottom = -3; sc.near = 1; sc.far = 18;
            key.shadow.bias = -0.0006;
            key.shadow.normalBias = 0.025;
            key.shadow.radius = 3;
        }
        scene.add(key);
        var rim = new T.DirectionalLight(0xff9d63, 0.8);
        rim.position.set(-4, 3.5, -4.5);
        scene.add(rim);
        var fill = new T.DirectionalLight(0x9db8ff, 0.28);
        fill.position.set(-5, 2, 4);
        scene.add(fill);

        // Plataforma / sombra
        var floor = new T.Group();
        scene.add(floor);
        var deco = null, particles = null;
        if (opts.platform === 'ring') {
            var disk = new T.Mesh(new T.CylinderGeometry(1.35, 1.45, 0.08, 56), mat('#1b1b22', { roughness: 0.5, metalness: 0.25 }));
            disk.position.y = -0.04;
            disk.receiveShadow = true;
            floor.add(disk);
            var ring = new T.Mesh(new T.TorusGeometry(1.4, 0.035, 8, 64), new T.MeshBasicMaterial({ color: 0xff5a2b }));
            ring.rotation.x = PI / 2; ring.position.y = 0.005;
            floor.add(ring);
            var halo = new T.Mesh(new T.TorusGeometry(1.4, 0.1, 8, 64),
                new T.MeshBasicMaterial({ color: 0xff5a2b, transparent: true, opacity: 0.16, depthWrite: false }));
            halo.rotation.x = PI / 2; halo.position.y = 0.004;
            floor.add(halo);
            // brillo radial sobre la plataforma
            var gc = document.createElement('canvas'); gc.width = gc.height = 128;
            var gx = gc.getContext('2d');
            var gg = gx.createRadialGradient(64, 64, 4, 64, 64, 62);
            gg.addColorStop(0, 'rgba(255,120,70,.38)'); gg.addColorStop(1, 'rgba(255,120,70,0)');
            gx.fillStyle = gg; gx.fillRect(0, 0, 128, 128);
            var glow = new T.Mesh(new T.CircleGeometry(1.32, 48),
                new T.MeshBasicMaterial({ map: new T.CanvasTexture(gc), transparent: true, depthWrite: false }));
            glow.rotation.x = -PI / 2; glow.position.y = 0.003;
            floor.add(glow);
            // marcas giratorias en el borde
            deco = new T.Group();
            for (var di = 0; di < 28; di++) {
                var tk = new T.Mesh(new T.BoxGeometry(0.14, 0.01, 0.025),
                    new T.MeshBasicMaterial({ color: 0xff5a2b, transparent: true, opacity: di % 2 ? 0.25 : 0.7 }));
                var an = di / 28 * PI * 2;
                tk.position.set(Math.cos(an) * 1.16, 0.006, Math.sin(an) * 1.16);
                tk.rotation.y = -an + PI / 2;
                deco.add(tk);
            }
            floor.add(deco);
        } else {
            var sc2 = document.createElement('canvas'); sc2.width = sc2.height = 128;
            var sx = sc2.getContext('2d');
            var gr = sx.createRadialGradient(64, 64, 4, 64, 64, 62);
            gr.addColorStop(0, 'rgba(0,0,0,.4)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
            sx.fillStyle = gr; sx.fillRect(0, 0, 128, 128);
            var sh = new T.Mesh(new T.PlaneGeometry(2.6, 2.6),
                new T.MeshBasicMaterial({ map: new T.CanvasTexture(sc2), transparent: true, depthWrite: false }));
            sh.rotation.x = -PI / 2; sh.position.y = 0.01;
            floor.add(sh);
            if (useShadows) {                       // sombra real proyectada por el muñeco
                var cast = new T.Mesh(new T.PlaneGeometry(6, 6), new T.ShadowMaterial({ opacity: 0.3 }));
                cast.rotation.x = -PI / 2; cast.position.y = 0.012;
                cast.receiveShadow = true;
                floor.add(cast);
            }
        }

        // Partículas flotantes (chispas)
        if ((opts.platform === 'ring' || opts.particles) && !calm) {
            var PN = 46, pa = new Float32Array(PN * 3), pv = [], pr = rng(5);
            for (var pn = 0; pn < PN; pn++) {
                var pang = pr() * PI * 2, prad = 0.5 + pr() * 1.5;
                pa[pn * 3] = Math.cos(pang) * prad;
                pa[pn * 3 + 1] = pr() * 3.6;
                pa[pn * 3 + 2] = Math.sin(pang) * prad;
                pv.push({ s: 0.12 + pr() * 0.22, p: pr() * 6.28 });
            }
            var pg = new T.BufferGeometry();
            pg.setAttribute('position', new T.BufferAttribute(pa, 3));
            var dc = document.createElement('canvas'); dc.width = dc.height = 64;
            var dx = dc.getContext('2d');
            var dg = dx.createRadialGradient(32, 32, 1, 32, 32, 30);
            dg.addColorStop(0, 'rgba(255,255,255,1)'); dg.addColorStop(0.4, 'rgba(255,200,150,.6)'); dg.addColorStop(1, 'rgba(255,160,100,0)');
            dx.fillStyle = dg; dx.fillRect(0, 0, 64, 64);
            particles = new T.Points(pg, new T.PointsMaterial({
                size: 0.085, map: new T.CanvasTexture(dc), transparent: true, opacity: 0.85,
                depthWrite: false, blending: T.AdditiveBlending, color: 0xffa066
            }));
            particles.frustumCulled = false;
            particles.userData.pv = pv;
            scene.add(particles);
        }
        fixColors(scene);

        var current = null;       // { root, parts }
        var cfg = merge(config);
        var holder = new T.Group();   // gira sobre sí mismo (arrastrar / giro)
        scene.add(holder);

        function rebuild() {
            if (current) { holder.remove(current.root); disposeTree(current.root); }
            var c = merge(cfg);
            if (opts.seasonalHat && c.accessory === 'ninguno' &&
                document.documentElement.classList.contains('xm')) {
                c.accessory = 'gorro_navidad';
            }
            current = buildCharacter(c);
            fixColors(current.root);
            shadowify(current.root);
            holder.add(current.root);
        }
        rebuild();

        /* ── Estado de animación ── */
        var clock = new T.Clock();
        var t = 0, raf = 0, running = true, disposed = false, tabVisible = !global.document.hidden;
        var action = null;                       // { name, t0, dur }
        var blinkAt = 2.2, blinkT = -1;
        var look = { x: 0, y: 0, tx: 0, ty: 0 };
        var spin = { rot: 0, auto: !!opts.autoRotate };
        var dragging = false, lastX = 0;
        var cur = { aLz: 0.16, aLe: 0.0, aRz: -0.16, aRe: 0.0, y: 0, tilt: 0, lean: 0 };

        function easeIO(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
        function env(p, a, b) {                        // entra, mantiene, sale (p en 0..1)
            if (p < a) { return easeIO(p / a); }
            if (p > 1 - b) { return easeIO((1 - p) / b); }
            return 1;
        }

        function play(name) {
            var durs = { wave: 3.4, flex: 2.8, jump: 1.1, spin: 1.3 };
            action = { name: name, t0: t, dur: durs[name] || 2 };
        }

        // El bucle solo existe mientras el personaje se ve (pantalla + pestaña visibles)
        function wake() {
            if (!raf && !disposed && running && tabVisible) {
                clock.getDelta();                      // descarta el tiempo dormido
                raf = global.requestAnimationFrame(tick);
            }
        }

        function tick() {
            raf = 0;
            if (disposed || !running || !tabVisible) { return; }
            raf = global.requestAnimationFrame(tick);
            var dt = Math.min(clock.getDelta(), 0.05);
            t += dt;
            var P = current.parts;

            // ── Objetivo de pose (reposo) ──
            var tgt = {
                aLz: 0.16 + Math.sin(t * 1.6) * 0.03 * sway, aLe: 0.0,
                aRz: -0.16 - Math.sin(t * 1.6 + 1) * 0.03 * sway, aRe: 0.0,
                y: Math.sin(t * 2.1) * 0.014 * sway, tilt: 0, lean: 0
            };
            var rootSpin = 0;

            if (action) {
                var p = (t - action.t0) / action.dur;
                if (p >= 1) { action = null; }
                else {
                    var e = env(p, 0.14, 0.18);
                    if (action.name === 'wave') {
                        tgt.aLz += (2.25 - tgt.aLz) * e;
                        tgt.aLe = Math.sin(t * 9) * 0.55 * e;
                        tgt.tilt = 0.12 * e;
                    } else if (action.name === 'flex') {
                        tgt.aLz += (1.5 - tgt.aLz) * e;
                        tgt.aRz += (-1.5 - tgt.aRz) * e;
                        tgt.aLe = 1.75 * e;
                        tgt.aRe = -1.75 * e;
                        tgt.y += Math.abs(Math.sin(t * 6)) * 0.05 * e;
                    } else if (action.name === 'jump') {
                        tgt.y += Math.abs(Math.sin(p * PI)) * 0.55;
                        tgt.aLz += (2.5 - tgt.aLz) * e;
                        tgt.aRz += (-2.5 - tgt.aRz) * e;
                    } else if (action.name === 'spin') {
                        rootSpin = easeIO(Math.min(p / 0.85, 1)) * PI * 2;
                    }
                }
            }

            // Suavizado (los brazos "siguen" el objetivo)
            var k = 1 - Math.exp(-dt * 14);
            cur.aLz += (tgt.aLz - cur.aLz) * k;
            cur.aLe += (tgt.aLe - cur.aLe) * k;
            cur.aRz += (tgt.aRz - cur.aRz) * k;
            cur.aRe += (tgt.aRe - cur.aRe) * k;
            cur.y   += (tgt.y   - cur.y)   * k;
            cur.tilt += (tgt.tilt - cur.tilt) * k;

            P.arms.L.upper.rotation.z = cur.aLz;
            P.arms.L.elbow.rotation.z = cur.aLe;
            P.arms.R.upper.rotation.z = cur.aRz;
            P.arms.R.elbow.rotation.z = cur.aRe;
            P.body.position.y = cur.y;
            P.torso.scale.y = 0.5 * (1 + Math.sin(t * 2.1) * 0.012 * sway);

            // Cabeza: mira hacia el puntero
            look.x += (look.tx - look.x) * (1 - Math.exp(-dt * 6));
            look.y += (look.ty - look.y) * (1 - Math.exp(-dt * 6));
            P.head.rotation.y = look.x * 0.55 * sway;
            P.head.rotation.x = look.y * 0.28 * sway;
            P.head.rotation.z = cur.tilt + Math.sin(t * 1.3) * 0.015 * sway;

            // Parpadeo
            if (blinkT < 0 && t > blinkAt) { blinkT = 0; }
            var sy = 1;
            if (blinkT >= 0) {
                blinkT += dt;
                sy = Math.max(0.08, Math.abs(1 - blinkT / 0.07));
                if (blinkT > 0.14) { blinkT = -1; blinkAt = t + 2 + Math.random() * 3; sy = 1; }
            }
            P.eyes.forEach(function (ey) { if (!ey.closed) { ey.g.scale.y = sy; } });

            // Giro: arrastrando / automático / acción
            if (spin.auto && !dragging) { spin.rot += dt * 0.6; }
            holder.rotation.y = spin.rot + rootSpin;

            // Cámara suave (zoom / inclinación)
            var kz = 1 - Math.exp(-dt * 9);
            view.zoom += (view.tzoom - view.zoom) * kz;
            view.pitch += (view.tpitch - view.pitch) * kz;
            view.panY = (1 - view.zoom) * 0.75;
            placeCamera();

            if (deco && !calm) { deco.rotation.y = t * 0.12; }
            if (particles) {
                var arr = particles.geometry.attributes.position.array, pv2 = particles.userData.pv;
                for (var q = 0; q < pv2.length; q++) {
                    arr[q * 3 + 1] += dt * pv2[q].s;
                    if (arr[q * 3 + 1] > 3.8) { arr[q * 3 + 1] = 0; }
                    arr[q * 3] += Math.sin(t * 0.8 + pv2[q].p) * dt * 0.05;
                }
                particles.geometry.attributes.position.needsUpdate = true;
            }

            renderer.render(scene, camera);
        }

        /* ── Eventos ── */
        function onMove(ev) {
            var r = canvas.getBoundingClientRect();
            if (!r.width) { return; }
            var nx = ((ev.clientX - (r.left + r.width / 2)) / (global.innerWidth * 0.5));
            var ny = ((ev.clientY - (r.top + r.height * 0.25)) / (global.innerHeight * 0.5));
            look.tx = Math.max(-1, Math.min(1, nx));
            look.ty = Math.max(-1, Math.min(1, ny));
        }
        global.addEventListener('pointermove', onMove, { passive: true });

        var pointers = {}, pinchD = 0, lastY = 0;
        function pcount() { return Object.keys(pointers).length; }
        function pinchDist() {
            var k = Object.keys(pointers), a = pointers[k[0]], b = pointers[k[1]];
            return Math.hypot(a.x - b.x, a.y - b.y);
        }
        function onDown(ev) {
            if (!opts.drag) { return; }
            pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
            dragging = true; lastX = ev.clientX; lastY = ev.clientY;
            if (pcount() === 2) { pinchD = pinchDist(); }
            try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
        }
        function onDrag(ev) {
            if (!dragging || !pointers[ev.pointerId]) { return; }
            pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY };
            if (pcount() >= 2) {                         // pellizco = zoom
                var d = pinchDist();
                if (pinchD) { view.tzoom = clamp(view.tzoom * (pinchD / d), 0.5, 1.3); }
                pinchD = d;
                return;
            }
            spin.rot += (ev.clientX - lastX) * 0.012;                       // horizontal = girar
            view.tpitch = clamp(view.tpitch + (ev.clientY - lastY) * 0.005, -0.3, 0.5);   // vertical = inclinar
            lastX = ev.clientX; lastY = ev.clientY;
        }
        function onUp(ev) {
            delete pointers[ev.pointerId];
            if (!pcount()) { dragging = false; }
            pinchD = 0;
        }
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onDrag);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);
        function resetView() { view.tzoom = 1; view.tpitch = 0; spin.rot = 0; }
        if (opts.drag) {
            canvas.addEventListener('wheel', function (ev) {
                ev.preventDefault();
                view.tzoom = clamp(view.tzoom * Math.exp(ev.deltaY * 0.0012), 0.5, 1.3);
            }, { passive: false });
            canvas.addEventListener('dblclick', resetView);          // doble clic = centrar
        }

        if (opts.onClick) {
            canvas.style.cursor = 'pointer';
            canvas.addEventListener('click', function () { opts.onClick(api); });
        }

        function resize() {
            var w = container.clientWidth, h = container.clientHeight;
            if (!w || !h) { return; }
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            // Si el contenedor es angosto, alejar la cámara para que quepa el muñeco
            var need = 2.4;
            var fovRad = camera.fov * PI / 180;
            var distH = (3.85 / 2) / Math.tan(fovRad / 2);
            var distW = (need / camera.aspect) / Math.tan(fovRad / 2);
            view.dist = Math.max(distH * (camDist / 8.6), distW);
            camera.updateProjectionMatrix();
            placeCamera();
        }
        var ro = null;
        if (global.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(container); }
        else { global.addEventListener('resize', resize); }
        resize();

        var io = null;
        if (global.IntersectionObserver) {
            io = new IntersectionObserver(function (en) { running = en[0].isIntersecting; wake(); });
            io.observe(container);
        }
        function onVis() { tabVisible = !global.document.hidden; wake(); }
        global.document.addEventListener('visibilitychange', onVis);

        wake();

        var api = {
            setConfig: function (c) { cfg = merge(c); rebuild(); },
            getConfig: function () { return merge(cfg); },
            play: play,
            setAutoRotate: function (v) { spin.auto = !!v; },
            resetRotation: function () { spin.rot = 0; },
            resetView: resetView,
            zoomBy: function (f) { view.tzoom = clamp(view.tzoom * f, 0.5, 1.3); },
            snapshot: function () { renderer.render(scene, camera); return canvas.toDataURL('image/png'); },
            canvas: canvas,
            dispose: function () {
                disposed = true;
                global.cancelAnimationFrame(raf);
                global.document.removeEventListener('visibilitychange', onVis);
                global.removeEventListener('pointermove', onMove);
                if (ro) { ro.disconnect(); } else { global.removeEventListener('resize', resize); }
                if (io) { io.disconnect(); }
                disposeTree(scene);
                renderer.dispose();
                if (renderer.forceContextLoss) { renderer.forceContextLoss(); }   // libera el contexto WebGL (el navegador permite pocos)
                if (canvas.parentNode) { canvas.parentNode.removeChild(canvas); }
            }
        };
        return api;
    }

    /* ══════════════════════════════════════════════════════════════════
       MINIATURAS: una imagen 3D real de cada opción (un solo renderizador compartido)
       ══════════════════════════════════════════════════════════════════ */
    var TH = null;
    var FOCUS = {
        head:  { y: 2.34, h: 2.2 },
        face:  { y: 2.28, h: 1.6 },
        torso: { y: 1.38, h: 2.3 },
        legs:  { y: 0.55, h: 2.0 },
        feet:  { y: 0.15, h: 1.1 },
        body:  { y: 1.5,  h: 3.9 },
        hand:  { y: 1.75, h: 2.9, x: -0.45 }
    };

    /* Qué ajustes NO se ven en cada encuadre (solo se omite lo que seguro queda fuera de cuadro).
       La clave de caché usa el resto, así una miniatura solo se redibuja si cambia algo visible. */
    var THUMB_SKIP = {
        head:  ['bottom', 'bottom_color', 'shoes_color', 'item'],
        face:  ['bottom', 'bottom_color', 'shoes_color', 'item'],
        torso: ['shoes_color'],
        legs:  ['hair_style', 'hair_color', 'beard', 'face', 'eye_color', 'accessory'],
        feet:  ['hair_style', 'hair_color', 'beard', 'face', 'eye_color', 'accessory', 'top', 'top_color', 'logo', 'item'],
        body:  [],
        hand:  ['shoes_color']
    };
    var THUMB_MAX = 240, thumbCache = new Map();

    function thumbKey(config, focus, size) {
        var c = merge(config), skip = THUMB_SKIP[focus] || [], out = [focus || 'body', size || 144];
        for (var k in DEFAULTS) { if (skip.indexOf(k) === -1) { out.push(c[k]); } }
        return out.join('|');
    }
    function thumbPeek(config, focus, size) {           // ¿ya está dibujada? (sin renderizar)
        var key = thumbKey(config, focus, size || 144), hit = thumbCache.get(key);
        if (hit) { thumbCache.delete(key); thumbCache.set(key, hit); }   // recién usada
        return hit || null;
    }

    function thumbInit() {
        if (TH) { return TH; }
        var r;
        try {
            r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
        } catch (e) { TH = { fail: true }; return TH; }
        r.setPixelRatio(1);
        r.setClearColor(0x000000, 0);
        r.outputEncoding = T.sRGBEncoding;
        r.toneMapping = T.ACESFilmicToneMapping;
        r.domElement.addEventListener('webglcontextlost', function () { TH = null; });   // se recrea en la próxima miniatura
        var sc = new T.Scene();
        sc.add(new T.HemisphereLight(0xdfe6ff, 0x4a4256, 0.7));
        var k = new T.DirectionalLight(0xfff0dd, 1.1); k.position.set(3, 5, 6); sc.add(k);
        var rm = new T.DirectionalLight(0xff9d63, 0.7); rm.position.set(-4, 3, -4); sc.add(rm);
        var holder = new T.Group();
        sc.add(holder);
        TH = { r: r, scene: sc, cam: new T.PerspectiveCamera(24, 1, 0.1, 100), holder: holder, size: 0 };
        return TH;
    }

    function thumbnail(config, focus, size) {
        size = size || 144;
        var cached = thumbPeek(config, focus, size);
        if (cached) { return cached; }
        var S = thumbInit();
        if (S.fail) { return null; }
        if (S.size !== size) { S.r.setSize(size, size, false); S.size = size; }
        var f = FOCUS[focus] || FOCUS.body;
        var ch = buildCharacter(merge(config));
        fixColors(ch.root);
        var A = ch.parts.arms;
        A.L.upper.rotation.z = 0.14;
        A.R.upper.rotation.z = -0.14;
        if (focus === 'hand') {                       // brazo levantado para lucir el objeto
            A.R.upper.rotation.z = -1.5;
            A.R.elbow.rotation.z = -1.75;
        }
        S.holder.rotation.y = -0.38;
        S.holder.add(ch.root);
        var dist = (f.h / 2) / Math.tan(S.cam.fov * PI / 360);
        S.cam.position.set(f.x || 0, f.y + 0.12, dist);
        S.cam.lookAt(f.x || 0, f.y, 0);
        S.r.render(S.scene, S.cam);
        var url = S.r.domElement.toDataURL('image/png');
        S.holder.remove(ch.root);
        disposeTree(ch.root);
        if (url && url.length > 64) {
            thumbCache.set(thumbKey(config, focus, size), url);
            if (thumbCache.size > THUMB_MAX) { thumbCache.delete(thumbCache.keys().next().value); }
        }
        return url;
    }

    global.BFAvatar = { version: '2.0', create: create, DEFAULTS: DEFAULTS, merge: merge,
                        thumbnail: thumbnail, thumbnailPeek: thumbPeek, thumbnailKey: thumbKey };
})(window);
