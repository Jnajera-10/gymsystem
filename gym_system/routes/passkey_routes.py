"""
Rutas de passkeys (Face ID / huella / Windows Hello).

  Registro  (requiere sesión):  POST /passkey/register/options  y  /register/verify
  Login     (público):          POST /passkey/login/options     y  /login/verify
  Gestión   (requiere sesión):  GET  /passkey/list, POST /passkey/<id>/delete
  Admin:                        POST /passkey/admin/revoke/<user_id>

Todas las POST pasan por la protección CSRF global (header X-CSRFToken).
"""
from datetime import datetime

import pytz
from flask import (Blueprint, Response, current_app, flash, jsonify, redirect,
                   request, session, url_for)
from webauthn.helpers import base64url_to_bytes

from database.db import db
from database.models.user import User
from database.models.webauthn_credential import WebAuthnCredential
from services import passkey_service as pk
from utils.security import login_required, role_required

BOGOTA = pytz.timezone('America/Bogota')
passkey_bp = Blueprint('passkey', __name__, url_prefix='/passkey')

GENERIC_LOGIN_ERROR = 'No se pudo verificar tu huella / Face ID. Usa tu contraseña o inténtalo de nuevo.'


def _now():
    return datetime.now(BOGOTA).replace(tzinfo=None)


def _audit(action, record_id, detail=None):
    try:
        from services.audit_service import AuditService
        AuditService.log(action, 'webauthn_credentials', record_id, new_value=detail)
    except Exception:                                   # la auditoría nunca debe romper el flujo
        db.session.rollback()


def _err(msg, status=400):
    return jsonify({'ok': False, 'error': msg}), status


# ── Registro ─────────────────────────────────────────────────────────
@passkey_bp.route('/register/options', methods=['POST'])
@login_required
def register_options():
    user = db.session.get(User, session['user_id'])
    if not user or not user.is_active:
        return _err('Usuario no válido.', 403)
    if user.passkeys.count() >= pk.MAX_PASSKEYS_PER_USER:
        return _err(f'Máximo {pk.MAX_PASSKEYS_PER_USER} dispositivos por usuario. Elimina alguno primero.')
    return Response(pk.registration_options_json(user), mimetype='application/json')


@passkey_bp.route('/register/verify', methods=['POST'])
@login_required
def register_verify():
    user = db.session.get(User, session['user_id'])
    if not user or not user.is_active:
        return _err('Usuario no válido.', 403)
    body = request.get_json(silent=True) or {}
    credential = body.get('credential')
    if not isinstance(credential, dict):
        return _err('Solicitud inválida.')
    try:
        cred_id, public_key, sign_count, transports = pk.verify_registration(credential)
    except Exception as exc:
        current_app.logger.warning('[passkey] registro rechazado: %s', exc)
        return _err('No se pudo registrar este dispositivo. Inténtalo de nuevo.')

    if WebAuthnCredential.query.filter_by(credential_id=cred_id).first():
        return _err('Este dispositivo ya está registrado.')

    row = WebAuthnCredential(
        user_id=user.id,
        credential_id=cred_id,
        public_key=public_key,
        sign_count=sign_count,
        transports=transports or None,
        device_name=pk.clean_device_name(body.get('device_name'), request.headers.get('User-Agent', '')),
    )
    db.session.add(row)
    db.session.commit()
    _audit('passkey_registrada', row.id, row.device_name)
    return jsonify({'ok': True, 'passkey': row.to_dict()})


# ── Login (público) ──────────────────────────────────────────────────
@passkey_bp.route('/login/options', methods=['POST'])
def login_options():
    return Response(pk.authentication_options_json(), mimetype='application/json')


@passkey_bp.route('/login/verify', methods=['POST'])
def login_verify():
    credential = request.get_json(silent=True)
    if not isinstance(credential, dict) or not isinstance(credential.get('id'), str):
        return _err(GENERIC_LOGIN_ERROR, 401)

    stored = WebAuthnCredential.query.filter_by(credential_id=credential['id']).first()
    if not stored:
        pk._pop_challenge(pk._AUTH_KEY)                  # consumir el reto igualmente
        return _err(GENERIC_LOGIN_ERROR, 401)

    user = stored.user
    # Mismas reglas que el login por contraseña: cuenta activa y no bloqueada.
    if not user or not user.is_active:
        pk._pop_challenge(pk._AUTH_KEY)
        return _err(GENERIC_LOGIN_ERROR, 401)
    if user.locked_until and user.locked_until.replace(tzinfo=None) > _now():
        pk._pop_challenge(pk._AUTH_KEY)
        return _err('Cuenta bloqueada temporalmente. Inténtalo más tarde.', 401)

    # El user_handle que entrega el dispositivo debe coincidir con el dueño de la passkey.
    handle = (credential.get('response') or {}).get('userHandle')
    if handle:
        try:
            if base64url_to_bytes(handle) != pk.user_handle(user):
                pk._pop_challenge(pk._AUTH_KEY)
                return _err(GENERIC_LOGIN_ERROR, 401)
        except Exception:
            return _err(GENERIC_LOGIN_ERROR, 401)

    try:
        verified = pk.verify_authentication(credential, stored)
    except Exception as exc:
        current_app.logger.warning('[passkey] login rechazado (usuario %s): %s', user.id, exc)
        return _err(GENERIC_LOGIN_ERROR, 401)

    stored.sign_count = verified.new_sign_count
    stored.last_used_at = _now()
    user.last_login = _now()
    user.failed_attempts = 0
    user.locked_until = None
    db.session.commit()

    # Sesión nueva (evita fijación de sesión) con los mismos datos del login normal.
    session.clear()
    session['user_id'] = user.id
    session['user_role'] = user.role
    session['user_username'] = user.username
    session['avatar_greet'] = True
    _audit('login_passkey', stored.id, user.username)
    return jsonify({'ok': True, 'redirect': url_for('auth.welcome')})


# ── Gestión ──────────────────────────────────────────────────────────
@passkey_bp.route('/list')
@login_required
def list_mine():
    rows = (WebAuthnCredential.query.filter_by(user_id=session['user_id'])
            .order_by(WebAuthnCredential.created_at.desc()).all())
    return jsonify({'ok': True, 'passkeys': [r.to_dict() for r in rows]})


@passkey_bp.route('/<int:cred_id>/delete', methods=['POST'])
@login_required
def delete_mine(cred_id):
    row = WebAuthnCredential.query.filter_by(id=cred_id, user_id=session['user_id']).first()
    if not row:
        return _err('No encontrado.', 404)
    name = row.device_name
    db.session.delete(row)
    db.session.commit()
    _audit('passkey_eliminada', cred_id, name)
    return jsonify({'ok': True})


@passkey_bp.route('/admin/revoke/<int:user_id>', methods=['POST'])
@login_required
@role_required('admin')
def admin_revoke(user_id):
    """El admin elimina todas las passkeys de un usuario (celular perdido, salida del empleado...)."""
    n = WebAuthnCredential.query.filter_by(user_id=user_id).delete()
    db.session.commit()
    _audit('passkeys_revocadas_admin', user_id, f'{n} dispositivo(s)')
    flash(f'Se revocaron {n} dispositivo(s) de acceso biométrico.', 'success')
    return redirect(url_for('user.index'))
