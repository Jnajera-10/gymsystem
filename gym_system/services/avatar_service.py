"""Personaje 3D de los usuarios (admin y recepcionista).

La configuración se guarda como JSON, pero SIEMPRE pasa por `sanitize()`:
solo se aceptan valores de las listas permitidas y colores #RRGGBB, así que
nada raro del navegador llega a la base de datos ni de vuelta a la pantalla.
"""
import json
import re

from database.db import db
from database.models.avatar import UserAvatar

_HEX = re.compile(r'^#[0-9a-fA-F]{6}$')


class AvatarService:

    # Solo estos roles tienen personaje
    ALLOWED_ROLES = ('admin', 'recepcionista')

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
    def get_config(cls, user_id, role=None):
        """Configuración guardada del usuario (o la de por defecto si aún no creó una)."""
        try:
            row = UserAvatar.query.get(user_id)
            if row and row.config:
                return cls.sanitize(json.loads(row.config), role)
        except Exception:
            db.session.rollback()   # nunca romper el dashboard por el personaje
        return cls.default_config(role)

    @classmethod
    def has_saved(cls, user_id):
        try:
            return UserAvatar.query.get(user_id) is not None
        except Exception:
            db.session.rollback()
            return False

    @classmethod
    def save_config(cls, user_id, raw, role=None):
        cfg = cls.sanitize(raw, role)
        row = UserAvatar.query.get(user_id)
        payload = json.dumps(cfg, separators=(',', ':'))
        if row:
            row.config = payload
        else:
            db.session.add(UserAvatar(user_id=user_id, config=payload))
        db.session.commit()
        return cfg
