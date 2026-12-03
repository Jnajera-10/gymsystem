import threading
import time

from flask import Blueprint, render_template, request, jsonify, session
from utils.security import login_required, role_required
from services.avatar_service import AvatarService

avatar_bp = Blueprint('avatar', __name__, url_prefix='/avatar')

ROLES = AvatarService.ALLOWED_ROLES

# ── Límite de ritmo por usuario (en memoria, por proceso) ───────────
# Guardar el personaje no necesita más de unas pocas veces por minuto.
_RATE_MAX, _RATE_WINDOW = 20, 60.0
_hits, _lock = {}, threading.Lock()


def _rate_limited(uid):
    now = time.monotonic()
    with _lock:
        q = [t for t in _hits.get(uid, ()) if now - t < _RATE_WINDOW]
        if len(q) >= _RATE_MAX:
            _hits[uid] = q
            return True
        q.append(now)
        _hits[uid] = q
        if len(_hits) > 2048:                       # evita crecer sin límite
            for k in [k for k, v in _hits.items() if not v or now - v[-1] >= _RATE_WINDOW]:
                _hits.pop(k, None)
    return False


@avatar_bp.route('/')
@login_required
@role_required(*ROLES)
def creator():
    """Creador del personaje 3D."""
    uid  = session.get('user_id')
    role = session.get('user_role')
    return render_template(
        'avatar/creator.html',
        avatar_data   = AvatarService.client_payload(uid, role),
        avatar_assets = AvatarService.client_assets(),
    )


@avatar_bp.route('/save', methods=['POST'])
@login_required
@role_required(*ROLES)
def save():
    """Guarda el personaje (JSON). Solo acepta application/json."""
    if not request.is_json:
        return jsonify(ok=False, error='Formato inválido.'), 400
    if (request.content_length or 0) > AvatarService.MAX_PAYLOAD:
        return jsonify(ok=False, error='Datos demasiado grandes.'), 413
    uid = session.get('user_id')
    if _rate_limited(uid):
        return jsonify(ok=False, error='Demasiados guardados seguidos. Espera un momento.'), 429
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('config'), dict):
        return jsonify(ok=False, error='Datos inválidos.'), 400
    try:
        cfg = AvatarService.save_config(uid, data['config'], session.get('user_role'))
    except Exception:
        from database.db import db
        db.session.rollback()
        return jsonify(ok=False, error='No se pudo guardar. Intenta de nuevo.'), 500
    return jsonify(ok=True, config=cfg)
