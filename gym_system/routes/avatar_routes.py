from flask import Blueprint, render_template, request, jsonify, session
from utils.security import login_required, role_required
from services.avatar_service import AvatarService

avatar_bp = Blueprint('avatar', __name__, url_prefix='/avatar')

ROLES = AvatarService.ALLOWED_ROLES


@avatar_bp.route('/')
@login_required
@role_required(*ROLES)
def creator():
    """Creador del personaje 3D."""
    uid  = session.get('user_id')
    role = session.get('user_role')
    return render_template(
        'avatar/creator.html',
        avatar_cfg      = AvatarService.get_config(uid, role),
        avatar_default  = AvatarService.default_config(role),
        avatar_options  = AvatarService.OPTIONS,
        avatar_skins    = AvatarService.SKIN_TONES,
        avatar_saved    = AvatarService.has_saved(uid),
    )


@avatar_bp.route('/save', methods=['POST'])
@login_required
@role_required(*ROLES)
def save():
    """Guarda el personaje (JSON). Solo acepta application/json."""
    if not request.is_json:
        return jsonify(ok=False, error='Formato inválido.'), 400
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or not isinstance(data.get('config'), dict):
        return jsonify(ok=False, error='Datos inválidos.'), 400
    try:
        cfg = AvatarService.save_config(session.get('user_id'), data['config'],
                                        session.get('user_role'))
    except Exception:
        from database.db import db
        db.session.rollback()
        return jsonify(ok=False, error='No se pudo guardar. Intenta de nuevo.'), 500
    return jsonify(ok=True, config=cfg)
