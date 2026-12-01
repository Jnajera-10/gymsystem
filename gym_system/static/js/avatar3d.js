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
 */
(function (global) {
    'use strict';

    var T = global.THREE;
    if (!T) { return; }

    var PI = Math.PI;

    /* ── Configuración por defecto (igual que avatar_service.py) ────── */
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
        var skinMat  = mat(cfg.skin);
        var topMat   = mat(cfg.top_color);
        var botMat   = mat(cfg.bottom_color);
        var shoeMat  = mat(cfg.shoes_color);
        var hairMat  = mat(cfg.hair_color, { roughness: 0.55 });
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
            var cv = document.createElement('canvas');
            cv.width = 320; cv.height = 128;
            var cx = cv.getContext('2d');
            cx.clearRect(0, 0, 320, 128);
            cx.fillStyle = luminance(cfg.top_color) > 0.55 ? '#1b1b1b' : '#ffffff';
            cx.font = '900 54px Arial, Helvetica, sans-serif';
            cx.textAlign = 'center'; cx.textBaseline = 'middle';
            cx.fillText('BODY-FIT', 160, 54);
            cx.fillStyle = luminance(cfg.top_color) > 0.55 ? '#ff5a2b' : '#ffc107';
            cx.fillRect(70, 92, 180, 8);
            var tex = new T.CanvasTexture(cv);
            var decal = new T.Mesh(
                new T.SphereGeometry(1, 24, 12, PI / 2 - 0.62, 1.24, 1.17, 0.40),
                new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false,
                                          polygonOffset: true, polygonOffsetFactor: -2 })
            );
            decal.scale.set(0.40 * B.w * 1.012, 0.50 * 1.012, 0.29 * (0.9 + 0.1 * B.w) * 1.012);
            decal.position.y = torsoY;
            body.add(decal);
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

        /* Ojos */
        var eyeMat = new T.MeshBasicMaterial({ color: new T.Color(cfg.eye_color) });
        var eyes = [];
        var eyeGroup = new T.Group();
        head.add(eyeGroup);
        [-1, 1].forEach(function (s) {
            var closed = (cfg.face === 'guino' && s === 1) || false;
            var g = new T.Group();
            if (closed) {
                var arc = new T.Mesh(new T.TorusGeometry(0.07, 0.018, 6, 14, PI),
                    new T.MeshBasicMaterial({ color: 0x1b1b1b }));
                g.add(arc);
            } else {
                var big = cfg.face === 'sorpresa' ? 1.2 : 1;
                var eye = ellipsoid(0.072 * big, 0.098 * big, 0.04, eyeMat, 16);
                g.add(eye);
                var shine = ellipsoid(0.024, 0.024, 0.02, new T.MeshBasicMaterial({ color: 0xffffff }), 8);
                shine.position.set(0.022, 0.035, 0.03);
                g.add(shine);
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
        var hasBeard = cfg.beard === 'barba';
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

        /* Barba / bigote / perilla */
        var beardMat = mat(cfg.hair_color, { roughness: 0.8 });
        if (cfg.beard === 'barba') {
            var bd = new T.Mesh(new T.SphereGeometry(0.635, 32, 16, 0.08 * PI, 0.84 * PI, 0.645 * PI, 0.27 * PI), beardMat);
            bd.material.side = T.DoubleSide;
            head.add(bd);
        } else if (cfg.beard === 'bigote') {
            [-1, 1].forEach(function (s) {
                var mu = ellipsoid(0.085, 0.032, 0.04, beardMat, 12);
                onHead(mu, s * 0.065, -0.115, 0.012);
                mu.rotation.z = -s * 0.22;
                head.add(mu);
            });
        } else if (cfg.beard === 'perilla') {
            var pe = ellipsoid(0.07, 0.085, 0.05, beardMat, 12);
            onHead(pe, 0, -0.43, 0.0);
            head.add(pe);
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
        var red = mat('#d62d2d'), white = mat('#ffffff', { roughness: 0.95 });
        var g = new T.Group();
        g.position.set(0, 0.3, -0.04);
        g.rotation.x = -0.18;
        var cone = outline(new T.Mesh(new T.ConeGeometry(0.5, 0.78, 28), red), 0.014);
        cone.position.set(0, 0.42, -0.1);
        cone.rotation.x = -0.4;
        g.add(cone);
        var trim = outline(new T.Mesh(new T.TorusGeometry(0.55, 0.09, 12, 32), white), 0.01);
        trim.rotation.x = PI / 2;
        g.add(trim);
        var pom = outline(new T.Mesh(new T.SphereGeometry(0.12, 14, 12), white), 0.01);
        pom.position.set(0, 0.7, -0.36);
        g.add(pom);
        head.add(g);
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
                    if (m.map) { m.map.dispose(); }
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
        var canvas = renderer.domElement;
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.display = 'block';
        canvas.style.touchAction = opts.drag ? 'none' : 'auto';
        container.appendChild(canvas);

        var scene = new T.Scene();
        var camera = new T.PerspectiveCamera(opts.fov || 30, 1, 0.1, 100);
        var camDist = opts.distance || 8.6;   // 8.6 = encuadre normal
        camera.position.set(0, opts.camY !== undefined ? opts.camY : 1.55, camDist);
        var lookY = opts.lookY !== undefined ? opts.lookY : 1.48;
        camera.lookAt(0, lookY, 0);

        // Luces
        scene.add(new T.HemisphereLight(0xffffff, 0x8a8fa8, 0.95));
        var key = new T.DirectionalLight(0xffffff, 0.85);
        key.position.set(3, 5, 6);
        scene.add(key);
        var rim = new T.DirectionalLight(0xffb27a, 0.5);
        rim.position.set(-4, 3, -4);
        scene.add(rim);

        // Plataforma / sombra
        var floor = new T.Group();
        scene.add(floor);
        if (opts.platform === 'ring') {
            var disk = new T.Mesh(new T.CylinderGeometry(1.35, 1.45, 0.08, 40), mat('#1b1b22', { roughness: 0.6 }));
            disk.position.y = -0.04;
            floor.add(disk);
            var ring = new T.Mesh(new T.TorusGeometry(1.4, 0.035, 8, 48), new T.MeshBasicMaterial({ color: 0xff5a2b }));
            ring.rotation.x = PI / 2; ring.position.y = 0.005;
            floor.add(ring);
        } else {
            var sc = document.createElement('canvas'); sc.width = sc.height = 128;
            var sx = sc.getContext('2d');
            var gr = sx.createRadialGradient(64, 64, 4, 64, 64, 62);
            gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
            sx.fillStyle = gr; sx.fillRect(0, 0, 128, 128);
            var sh = new T.Mesh(new T.PlaneGeometry(2.6, 2.6),
                new T.MeshBasicMaterial({ map: new T.CanvasTexture(sc), transparent: true, depthWrite: false }));
            sh.rotation.x = -PI / 2; sh.position.y = 0.01;
            floor.add(sh);
        }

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
            holder.add(current.root);
        }
        rebuild();

        /* ── Estado de animación ── */
        var clock = new T.Clock();
        var t = 0, raf = 0, running = true, disposed = false;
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

        function tick() {
            if (disposed) { return; }
            raf = global.requestAnimationFrame(tick);
            if (!running) { return; }
            var dt = Math.min(clock.getDelta(), 0.05);
            t += dt;
            var P = current.parts;

            // ── Objetivo de pose (reposo) ──
            var tgt = {
                aLz: 0.16 + Math.sin(t * 1.6) * 0.03, aLe: 0.0,
                aRz: -0.16 - Math.sin(t * 1.6 + 1) * 0.03, aRe: 0.0,
                y: Math.sin(t * 2.1) * 0.014, tilt: 0, lean: 0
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
            P.torso.scale.y = 0.5 * (1 + Math.sin(t * 2.1) * 0.012);

            // Cabeza: mira hacia el puntero
            look.x += (look.tx - look.x) * (1 - Math.exp(-dt * 6));
            look.y += (look.ty - look.y) * (1 - Math.exp(-dt * 6));
            P.head.rotation.y = look.x * 0.55;
            P.head.rotation.x = look.y * 0.28;
            P.head.rotation.z = cur.tilt + Math.sin(t * 1.3) * 0.015;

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

        function onDown(ev) {
            if (!opts.drag) { return; }
            dragging = true; lastX = ev.clientX;
            try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
        }
        function onDrag(ev) {
            if (!dragging) { return; }
            spin.rot += (ev.clientX - lastX) * 0.012;
            lastX = ev.clientX;
        }
        function onUp() { dragging = false; }
        canvas.addEventListener('pointerdown', onDown);
        canvas.addEventListener('pointermove', onDrag);
        canvas.addEventListener('pointerup', onUp);
        canvas.addEventListener('pointercancel', onUp);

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
            camera.position.z = Math.max(distH * (camDist / 8.6), distW);
            camera.updateProjectionMatrix();
            camera.lookAt(0, lookY, 0);
        }
        var ro = null;
        if (global.ResizeObserver) { ro = new ResizeObserver(resize); ro.observe(container); }
        else { global.addEventListener('resize', resize); }
        resize();

        var io = null;
        if (global.IntersectionObserver) {
            io = new IntersectionObserver(function (en) { running = en[0].isIntersecting; clock.getDelta(); });
            io.observe(container);
        }

        tick();

        var api = {
            setConfig: function (c) { cfg = merge(c); rebuild(); },
            getConfig: function () { return merge(cfg); },
            play: play,
            setAutoRotate: function (v) { spin.auto = !!v; },
            resetRotation: function () { spin.rot = 0; },
            canvas: canvas,
            dispose: function () {
                disposed = true;
                global.cancelAnimationFrame(raf);
                global.removeEventListener('pointermove', onMove);
                if (ro) { ro.disconnect(); } else { global.removeEventListener('resize', resize); }
                if (io) { io.disconnect(); }
                disposeTree(scene);
                renderer.dispose();
                if (canvas.parentNode) { canvas.parentNode.removeChild(canvas); }
            }
        };
        return api;
    }

    global.BFAvatar = { create: create, DEFAULTS: DEFAULTS, merge: merge };
})(window);
