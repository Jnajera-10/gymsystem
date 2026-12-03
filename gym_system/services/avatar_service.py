"""Personaje 3D de los usuarios (admin y recepcionista).

La configuración se guarda como JSON, pero SIEMPRE pasa por `sanitize()`:
solo se aceptan valores de las listas permitidas y colores #RRGGBB, así que
nada raro del navegador llega a la base de datos ni de vuelta a la pantalla.

Esta clase es la ÚNICA fuente de verdad de opciones, etiquetas, paletas y
valores por defecto: el navegador los recibe desde aquí (ver `client_payload`),
así que no hay listas duplicadas en JavaScript que se desincronicen.
"""
import json
import os
import re

from database.db import db
from database.models.avatar import UserAvatar

_HEX = re.compile(r'^#[0-9a-fA-F]{6}$')

# Ruta (relativa a /static) del Three.js local. Si el archivo existe se usa
# primero; si no, el navegador cae al CDN (ver static/js/avatar_loader.js).
THREE_LOCAL = 'vendor/three/three.min.js'


class AvatarService:

    # Solo estos roles tienen personaje
    ALLOWED_ROLES = ('admin', 'recepcionista')

    # Tamaño máximo (bytes) del JSON que acepta /avatar/save
    MAX_PAYLOAD = 4096

    SKIN_TONES = ['#ffdfc4', '#f0c8a0', '#e0ac80', '#c68642',
                  '#a0693c', '#8d5524', '#6b4226', '#4a2c1a']

    # Opciones de lista (el orden es el que se muestra en el creador)
    OPTIONS = {
        'hair_style': ['calvo', 'corto', 'rapado', 'largo', 'cola',
                       'afro', 'mohicano', 'mono', 'rizado'],
        'beard':      ['ninguna', 'barba', 'bigote', 'perilla'],
        'face':       ['sonrisa', 'feliz', 'serio', 'guino', 'sorpresa'],
        'build':      ['delgado', 'normal', 'fuerte'],
        'top':        ['camiseta', 'tank', 'hoodie'],
        'bottom':     ['shorts', 'largo'],
        'accessory':  ['ninguno', 'gafas', 'gafas_sol', 'gorra', 'cinta',
                       'audifonos', 'gorro_navidad'],
        'item':       ['ninguno', 'mancuerna', 'botella', 'tablet'],
    }

    COLOR_KEYS = ['hair_color', 'eye_color', 'top_color',
                  'bottom_color', 'shoes_color', 'acc_color']

    # Etiquetas en español que ve el usuario en el creador
    LABELS = {
        'delgado': 'Delgado', 'normal': 'Normal', 'fuerte': 'Fuerte',
        'calvo': 'Calvo', 'corto': 'Corto', 'rapado': 'Rapado', 'largo': 'Largo',
        'cola': 'Cola', 'afro': 'Afro', 'mohicano': 'Mohicano', 'mono': 'Moño',
        'rizado': 'Rizado',
        'ninguna': 'Ninguna', 'barba': 'Barba', 'bigote': 'Bigote', 'perilla': 'Perilla',
        'sonrisa': 'Sonrisa', 'feliz': 'Feliz', 'serio': 'Serio', 'guino': 'Guiño',
        'sorpresa': 'Sorpresa',
        'camiseta': 'Camiseta', 'tank': 'Esqueleto', 'hoodie': 'Buzo',
        'shorts': 'Short',
        'ninguno': 'Ninguno', 'gafas': 'Gafas', 'gafas_sol': 'Gafas de sol',
        'gorra': 'Gorra', 'cinta': 'Cinta', 'audifonos': 'Audífonos',
        'gorro_navidad': 'Gorro navideño 🎅',
        'mancuerna': 'Mancuerna', 'botella': 'Botella', 'tablet': 'Tablet',
    }

    # Paletas rápidas del creador (además del selector de color libre)
    PALETTES = {
        'hair':  ['#1a1a1a', '#2b1b12', '#6b3e1e', '#a0612a', '#d9a441', '#f2d27a',
                  '#c0392b', '#e84393', '#2e86de', '#7f8c8d', '#ecf0f1'],
        'cloth': ['#ff5a2b', '#111111', '#ffffff', '#c62828', '#1e6b3a', '#1565c0',
                  '#f5c542', '#7b1fa2', '#00838f', '#455a64', '#e84393'],
        'eye':   ['#1b1b1b', '#3b2314', '#2e6da4', '#2e8b57', '#7a8a99'],
    }

    # ── Configuración ────────────────────────────────────────────────
    @classmethod
    def default_config(cls, role=None):
        is_admin = (role == 'admin')
        return {
            'skin':         '#e0ac80',
            'hair_style':   'corto',
            'hair_color':   '#2b1b12',
            'beard':        'ninguna',
            'eye_color':    '#1b1b1b',
            'face':         'sonrisa',
            'build':        'fuerte',
            'top':          'camiseta',
            'top_color':    '#111111' if is_admin else '#ff5a2b',
            'logo':         True,
            'bottom':       'shorts',
            'bottom_color': '#2c3e50',
            'shoes_color':  '#f5f5f5',
            'accessory':    'ninguno',
            'acc_color':    '#ff5a2b',
            'item':         'ninguno',
        }

    @classmethod
    def sanitize(cls, raw, role=None):
        """Devuelve una configuración completa y válida (lo inválido → valor por defecto)."""
        cfg = cls.default_config(role)
        if not isinstance(raw, dict):
            return cfg

        skin = raw.get('skin')
        if isinstance(skin, str) and skin.lower() in cls.SKIN_TONES:
            cfg['skin'] = skin.lower()

        for key, allowed in cls.OPTIONS.items():
            val = raw.get(key)
            if isinstance(val, str) and val in allowed:
                cfg[key] = val

        for key in cls.COLOR_KEYS:
            val = raw.get(key)
            if isinstance(val, str) and _HEX.match(val):
                cfg[key] = val.lower()

        if isinstance(raw.get('logo'), bool):
            cfg['logo'] = raw['logo']

        return cfg

    # ── Base de datos ────────────────────────────────────────────────
    @classmethod
    def _row(cls, user_id):
        """Fila del usuario o None. Una sola consulta (db.session.get usa el
        mapa de identidad: si ya se cargó en esta petición, no vuelve a la BD)."""
        try:
            return db.session.get(UserAvatar, user_id)
        except Exception:
            db.session.rollback()   # nunca romper el dashboard por el personaje
            return None

    @classmethod
    def get_state(cls, user_id, role=None):
        """(configuración, ¿ya guardó personaje?) con una sola consulta."""
        row = cls._row(user_id)
        if row is not None and row.config:
            try:
                return cls.sanitize(json.loads(row.config), role), True
            except (ValueError, TypeError):
                pass                # JSON dañado → se trata como "sin guardar"
        return cls.default_config(role), row is not None

    @classmethod
    def get_config(cls, user_id, role=None):
        """Configuración guardada del usuario (o la de por defecto si aún no creó una)."""
        return cls.get_state(user_id, role)[0]

    @classmethod
    def has_saved(cls, user_id):
        return cls._row(user_id) is not None

    @classmethod
    def save_config(cls, user_id, raw, role=None):
        cfg = cls.sanitize(raw, role)
        payload = json.dumps(cfg, separators=(',', ':'))
        row = db.session.get(UserAvatar, user_id)
        if row:
            row.config = payload
        else:
            db.session.add(UserAvatar(user_id=user_id, config=payload))
        db.session.commit()
        return cfg

    @classmethod
    def delete_for_user(cls, user_id):
        """Borra el personaje de un usuario (úsalo si algún día se elimina el usuario;
        `user_id` no es llave foránea a propósito, así que no se borra solo)."""
        try:
            row = db.session.get(UserAvatar, user_id)
            if row:
                db.session.delete(row)
                db.session.commit()
                return True
        except Exception:
            db.session.rollback()
        return False

    # ── Datos para el navegador ──────────────────────────────────────
    @classmethod
    def client_payload(cls, user_id, role=None):
        """Todo lo que necesita el creador, ya validado."""
        cfg, saved = cls.get_state(user_id, role)
        return {
            'config':   cfg,
            'defaults': cls.default_config(role),
            'options':  cls.OPTIONS,
            'skins':    cls.SKIN_TONES,
            'labels':   cls.LABELS,
            'palettes': cls.PALETTES,
            'saved':    saved,
        }

    @classmethod
    def client_assets(cls, app=None):
        """Dónde cargar Three.js y el motor.

        Si existe static/vendor/three/three.min.js (ver tools/vendor_three.py) se
        usa ese archivo propio; si no, el navegador usa el CDN. `AVATAR_THREE_SRI`
        (config) agrega verificación de integridad al CDN.
        """
        from flask import current_app, url_for
        app = app or current_app
        local = None
        try:
            if os.path.isfile(os.path.join(app.static_folder, *THREE_LOCAL.split('/'))):
                local = url_for('static', filename=THREE_LOCAL)
        except Exception:
            local = None
        return {
            'three_local': local,
            'three_sri':   app.config.get('AVATAR_THREE_SRI', '') or '',
            'engine':      url_for('static', filename='js/avatar3d.js'),
            'loader':      url_for('static', filename='js/avatar_loader.js'),
        }
