"""
Passkeys (WebAuthn) — inicio de sesión con Face ID / huella / Windows Hello.

Decisiones de diseño:
  * Es una ALTERNATIVA a la contraseña (la contraseña sigue funcionando).
  * Credenciales "discoverable" (resident key): el login no pide usuario;
    el dispositivo elige la passkey y la identidad sale de ella.
  * user_verification=REQUIRED: el dispositivo debe verificar la biometría/PIN,
    no basta con "tocar" una llave.
  * Los retos (challenge) viven en la sesión firmada, son de un solo uso y
    caducan a los 5 minutos.
  * rp_id / origin se derivan del Host de la petición, o se fijan con las
    variables WEBAUTHN_RP_ID y WEBAUTHN_ORIGIN (recomendado en producción).
"""
import os
import re
import time
from urllib.parse import urlsplit

from flask import request, session
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

RP_NAME = 'BodyFit'
CHALLENGE_TTL = 300          # segundos
MAX_PASSKEYS_PER_USER = 10

_REG_KEY = 'pk_reg_challenge'
_AUTH_KEY = 'pk_auth_challenge'


# ── Identidad del sitio (rp_id / origin) ─────────────────────────────
def rp_id():
    env = os.environ.get('WEBAUTHN_RP_ID', '').strip()
    if env:
        return env
    return request.host.split(':')[0]


def expected_origin():
    env = os.environ.get('WEBAUTHN_ORIGIN', '').strip()
    if env:
        origins = [o.strip().rstrip('/') for o in env.split(',') if o.strip()]
        return origins if len(origins) > 1 else origins[0]
    host = request.host
    hostname = host.split(':')[0]
    scheme = 'http' if hostname in ('localhost', '127.0.0.1') else 'https'
    return f'{scheme}://{host}'


def user_handle(user):
    return f'gym-user-{user.id}'.encode()


# ── Retos de un solo uso ─────────────────────────────────────────────
def _store_challenge(key, challenge):
    session[key] = {'c': bytes_to_base64url(challenge), 't': int(time.time())}


def _pop_challenge(key):
    data = session.pop(key, None)
    if not data or int(time.time()) - data.get('t', 0) > CHALLENGE_TTL:
        return None
    return base64url_to_bytes(data['c'])


# ── Utilidades ───────────────────────────────────────────────────────
def clean_device_name(raw, user_agent=''):
    name = re.sub(r'[\x00-\x1f\x7f<>]', '', (raw or '')).strip()[:60]
    if name:
        return name
    ua = user_agent or ''
    if 'iPhone' in ua:
        return 'iPhone'
    if 'iPad' in ua:
        return 'iPad'
    if 'Android' in ua:
        return 'Android'
    if 'Windows' in ua:
        return 'Windows'
    if 'Macintosh' in ua:
        return 'Mac'
    return 'Dispositivo'


def _descriptor(cred):
    transports = []
    for t in (cred.transports or '').split(','):
        try:
            transports.append(AuthenticatorTransport(t.strip()))
        except ValueError:
            pass
    return PublicKeyCredentialDescriptor(
        id=base64url_to_bytes(cred.credential_id), transports=transports or None)


# ── Registro ─────────────────────────────────────────────────────────
def registration_options_json(user):
    existing = [_descriptor(c) for c in user.passkeys]
    options = generate_registration_options(
        rp_id=rp_id(),
        rp_name=RP_NAME,
        user_id=user_handle(user),
        user_name=user.username,
        user_display_name=user.full_name or user.username,
        exclude_credentials=existing,                  # evita registrar el mismo dispositivo dos veces
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    _store_challenge(_REG_KEY, options.challenge)
    return options_to_json(options)


def verify_registration(credential_json):
    """Devuelve (credential_id_b64, public_key_b64, sign_count, transports_csv)."""
    challenge = _pop_challenge(_REG_KEY)
    if challenge is None:
        raise ValueError('El reto expiró. Inténtalo de nuevo.')
    verified = verify_registration_response(
        credential=credential_json,
        expected_challenge=challenge,
        expected_rp_id=rp_id(),
        expected_origin=expected_origin(),
        require_user_verification=True,
    )
    transports = ','.join(
        t for t in (credential_json.get('response', {}).get('transports') or [])
        if isinstance(t, str) and re.fullmatch(r'[a-z-]{2,12}', t))
    return (
        bytes_to_base64url(verified.credential_id),
        bytes_to_base64url(verified.credential_public_key),
        verified.sign_count,
        transports,
    )


# ── Autenticación ────────────────────────────────────────────────────
def authentication_options_json():
    options = generate_authentication_options(
        rp_id=rp_id(),
        user_verification=UserVerificationRequirement.REQUIRED,
        # Sin allow_credentials: el dispositivo ofrece sus passkeys (login sin escribir usuario).
    )
    _store_challenge(_AUTH_KEY, options.challenge)
    return options_to_json(options)


def verify_authentication(credential_json, stored):
    """Verifica la firma contra la passkey guardada. Lanza excepción si algo falla."""
    challenge = _pop_challenge(_AUTH_KEY)
    if challenge is None:
        raise ValueError('El reto expiró. Inténtalo de nuevo.')
    return verify_authentication_response(
        credential=credential_json,
        expected_challenge=challenge,
        expected_rp_id=rp_id(),
        expected_origin=expected_origin(),
        credential_public_key=base64url_to_bytes(stored.public_key),
        credential_current_sign_count=stored.sign_count or 0,
        require_user_verification=True,
    )
