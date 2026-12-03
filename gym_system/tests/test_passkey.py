"""
Pruebas de passkeys con un AUTENTICADOR DE SOFTWARE: genera llaves ES256 reales
y firma como lo haría Face ID / la huella del celular, así se prueba de punta a
punta el código del servidor contra la librería webauthn.
"""
import hashlib
import json
import os
import struct
import uuid

import cbor2
import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url

from app import create_app
from database.db import db
from database.models.user import User
from database.models.webauthn_credential import WebAuthnCredential
from utils.security import hash_password

ORIGIN = 'http://localhost'
RP_ID = 'localhost'


class SoftAuthenticator:
    """Simula un dispositivo con biometría: crea passkeys y firma desafíos."""

    def __init__(self):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.cred_id = os.urandom(32)
        self.counter = 0

    def _cose_key(self):
        n = self.key.public_key().public_numbers()
        return cbor2.dumps({1: 2, 3: -7, -1: 1,
                            -2: n.x.to_bytes(32, 'big'), -3: n.y.to_bytes(32, 'big')})

    def _client_data(self, typ, challenge_b64, origin=ORIGIN):
        return json.dumps({'type': typ, 'challenge': challenge_b64,
                           'origin': origin, 'crossOrigin': False}).encode()

    def create(self, options, origin=ORIGIN):
        rp_hash = hashlib.sha256(RP_ID.encode()).digest()
        cose = self._cose_key()
        auth_data = (rp_hash + bytes([0x45]) + struct.pack('>I', self.counter) + bytes(16)
                     + struct.pack('>H', len(self.cred_id)) + self.cred_id + cose)
        att_obj = cbor2.dumps({'fmt': 'none', 'attStmt': {}, 'authData': auth_data})
        cd = self._client_data('webauthn.create', options['challenge'], origin)
        return {
            'id': bytes_to_base64url(self.cred_id), 'rawId': bytes_to_base64url(self.cred_id),
            'type': 'public-key', 'clientExtensionResults': {},
            'response': {'clientDataJSON': bytes_to_base64url(cd),
                         'attestationObject': bytes_to_base64url(att_obj),
                         'transports': ['internal']},
        }

    def get(self, options, user_handle=None, counter=None, origin=ORIGIN, key=None):
        self.counter = self.counter + 1 if counter is None else counter
        rp_hash = hashlib.sha256(RP_ID.encode()).digest()
        auth_data = rp_hash + bytes([0x05]) + struct.pack('>I', self.counter)
        cd = self._client_data('webauthn.get', options['challenge'], origin)
        sig = (key or self.key).sign(auth_data + hashlib.sha256(cd).digest(), ec.ECDSA(hashes.SHA256()))
        return {
            'id': bytes_to_base64url(self.cred_id), 'rawId': bytes_to_base64url(self.cred_id),
            'type': 'public-key', 'clientExtensionResults': {},
            'response': {'authenticatorData': bytes_to_base64url(auth_data),
                         'clientDataJSON': bytes_to_base64url(cd),
                         'signature': bytes_to_base64url(sig),
                         'userHandle': bytes_to_base64url(user_handle) if user_handle else None},
        }


@pytest.fixture
def app():
    app = create_app()
    app.config['TESTING'] = True
    app.config['WTF_CSRF_ENABLED'] = False
    with app.app_context():
        db.create_all()
    return app


def _make_user(app, role='recepcionista', **kw):
    with app.app_context():
        u = User(username='u' + uuid.uuid4().hex[:8], email=uuid.uuid4().hex[:8] + '@t.co',
                 password_hash=hash_password('Passw0rd!'), full_name='Test', role=role,
                 is_active=True, **kw)
        db.session.add(u)
        db.session.commit()
        return u.id


def _login_session(client, uid, role='recepcionista'):
    with client.session_transaction() as s:
        s['user_id'] = uid
        s['user_role'] = role


def _handle(uid):
    return f'gym-user-{uid}'.encode()


def _register(client, auth, name='iPhone de prueba'):
    opts = client.post('/passkey/register/options').get_json()
    r = client.post('/passkey/register/verify',
                    json={'credential': auth.create(opts), 'device_name': name})
    return opts, r


def _login(app, auth, uid, **kw):
    c = app.test_client()
    opts = c.post('/passkey/login/options').get_json()
    return c, opts, c.post('/passkey/login/verify', json=auth.get(opts, user_handle=_handle(uid), **kw))


# ── Registro ─────────────────────────────────────────────────────────
def test_register_requires_session(app):
    r = app.test_client().post('/passkey/register/options')
    assert r.status_code in (302, 401)


def test_register_options_demand_biometrics_and_discoverable(app):
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    o = c.post('/passkey/register/options').get_json()
    assert o['authenticatorSelection']['residentKey'] == 'required'
    assert o['authenticatorSelection']['userVerification'] == 'required'
    assert o['rp']['id'] == 'localhost'


def test_register_ok_stores_only_public_data(app):
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    _, r = _register(c, SoftAuthenticator(), name='Mi <b>cel</b>')
    assert r.get_json()['ok'] is True
    with app.app_context():
        row = WebAuthnCredential.query.filter_by(user_id=uid).one()
        assert '<' not in row.device_name                       # sanitizado
        assert row.public_key and row.credential_id
    lst = c.get('/passkey/list').get_json()['passkeys']
    assert len(lst) == 1


def test_register_rejects_wrong_origin(app):
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    a = SoftAuthenticator(); opts = c.post('/passkey/register/options').get_json()
    r = c.post('/passkey/register/verify',
               json={'credential': a.create(opts, origin='https://sitio-falso.com')})
    assert r.get_json()['ok'] is False


def test_register_challenge_is_single_use(app):
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    a = SoftAuthenticator(); opts = c.post('/passkey/register/options').get_json()
    cred = a.create(opts)
    assert c.post('/passkey/register/verify', json={'credential': cred}).get_json()['ok'] is True
    assert c.post('/passkey/register/verify', json={'credential': cred}).get_json()['ok'] is False


def test_same_device_cannot_register_twice(app):
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    a = SoftAuthenticator()
    assert _register(c, a)[1].get_json()['ok'] is True
    assert _register(c, a)[1].get_json()['ok'] is False


def test_max_passkeys_per_user(app):
    from services.passkey_service import MAX_PASSKEYS_PER_USER
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    for _ in range(MAX_PASSKEYS_PER_USER):
        assert _register(c, SoftAuthenticator())[1].get_json()['ok'] is True
    assert c.post('/passkey/register/options').get_json()['ok'] is False


# ── Login ────────────────────────────────────────────────────────────
def _registered(app, role='recepcionista', **kw):
    uid = _make_user(app, role=role, **kw); c = app.test_client(); _login_session(c, uid, role)
    a = SoftAuthenticator(); assert _register(c, a)[1].get_json()['ok']
    return uid, a


def test_login_with_passkey_ok(app):
    uid, a = _registered(app)
    c, _, r = _login(app, a, uid)
    body = r.get_json()
    assert r.status_code == 200 and body['ok'] is True and body['redirect'].endswith('/auth/welcome')
    with c.session_transaction() as s:
        assert s['user_id'] == uid and s['user_role'] == 'recepcionista'
    with app.app_context():
        assert db.session.get(User, uid).last_login is not None
        assert WebAuthnCredential.query.filter_by(user_id=uid).one().last_used_at is not None


def test_login_options_are_public_and_usernameless(app):
    o = app.test_client().post('/passkey/login/options').get_json()
    assert o['userVerification'] == 'required' and not o.get('allowCredentials')


def test_login_replay_is_rejected(app):
    uid, a = _registered(app)
    c = app.test_client(); opts = c.post('/passkey/login/options').get_json()
    assertion = a.get(opts, user_handle=_handle(uid))
    assert c.post('/passkey/login/verify', json=assertion).status_code == 200
    c2 = app.test_client()                                   # otra sesión reutiliza la misma respuesta
    c2.post('/passkey/login/options')
    assert c2.post('/passkey/login/verify', json=assertion).status_code == 401


def test_login_wrong_key_signature_rejected(app):
    uid, a = _registered(app)
    impostor = ec.generate_private_key(ec.SECP256R1())
    c, _, r = _login(app, a, uid, key=impostor)
    assert r.status_code == 401
    with c.session_transaction() as s:
        assert 'user_id' not in s


def test_login_wrong_origin_rejected(app):
    uid, a = _registered(app)
    _, _, r = _login(app, a, uid, origin='https://phishing.com')
    assert r.status_code == 401


def test_login_without_challenge_rejected(app):
    uid, a = _registered(app)
    c = app.test_client()                                    # sin pedir /login/options antes
    r = c.post('/passkey/login/verify',
               json=a.get({'challenge': bytes_to_base64url(b'x' * 32)}, user_handle=_handle(uid)))
    assert r.status_code == 401


def test_login_unknown_credential_rejected(app):
    c = app.test_client(); opts = c.post('/passkey/login/options').get_json()
    r = c.post('/passkey/login/verify', json=SoftAuthenticator().get(opts))
    assert r.status_code == 401


def test_login_wrong_user_handle_rejected(app):
    uid, a = _registered(app)
    c = app.test_client(); opts = c.post('/passkey/login/options').get_json()
    r = c.post('/passkey/login/verify', json=a.get(opts, user_handle=b'gym-user-999999'))
    assert r.status_code == 401


def test_login_sign_count_rollback_rejected(app):
    """Contador que retrocede = posible clon de la passkey."""
    uid, a = _registered(app)
    assert _login(app, a, uid, counter=10)[2].status_code == 200
    assert _login(app, a, uid, counter=5)[2].status_code == 401


def test_inactive_user_cannot_login_with_passkey(app):
    uid, a = _registered(app)
    with app.app_context():
        db.session.get(User, uid).is_active = False; db.session.commit()
    assert _login(app, a, uid)[2].status_code == 401


def test_locked_user_cannot_login_with_passkey(app):
    from datetime import datetime, timedelta
    uid, a = _registered(app)
    with app.app_context():
        db.session.get(User, uid).locked_until = datetime.now() + timedelta(minutes=10); db.session.commit()
    assert _login(app, a, uid)[2].status_code == 401


# ── Gestión y revocación ─────────────────────────────────────────────
def test_user_can_delete_own_but_not_others(app):
    uid1, a1 = _registered(app); uid2, a2 = _registered(app)
    c = app.test_client(); _login_session(c, uid1)
    with app.app_context():
        mine = WebAuthnCredential.query.filter_by(user_id=uid1).one().id
        theirs = WebAuthnCredential.query.filter_by(user_id=uid2).one().id
    assert c.post(f'/passkey/{theirs}/delete').status_code == 404
    assert c.post(f'/passkey/{mine}/delete').get_json()['ok'] is True
    assert _login(app, a1, uid1)[2].status_code == 401       # ya no sirve


def test_admin_can_revoke_all_passkeys_of_user(app):
    uid, a = _registered(app)
    admin = _make_user(app, role='admin'); c = app.test_client(); _login_session(c, admin, 'admin')
    assert c.post(f'/passkey/admin/revoke/{uid}').status_code == 302
    assert _login(app, a, uid)[2].status_code == 401


def test_non_admin_cannot_revoke(app):
    uid, _ = _registered(app); other = _make_user(app)
    c = app.test_client(); _login_session(c, other)
    assert c.post(f'/passkey/admin/revoke/{uid}').status_code == 403
    with app.app_context():
        assert WebAuthnCredential.query.filter_by(user_id=uid).count() == 1


# ── CSRF y páginas ───────────────────────────────────────────────────
def test_passkey_endpoints_enforce_csrf():
    app = create_app(); app.config['TESTING'] = True           # CSRF activo
    c = app.test_client()
    r = c.post('/passkey/login/options')
    assert r.status_code == 400 and r.get_json()['ok'] is False


def test_login_page_shows_passkey_button_and_csrf_meta(app):
    html = app.test_client().get('/auth/login').get_data(as_text=True)
    assert 'passkeyBtn' in html and 'name="csrf-token"' in html and 'passkey.js' in html


def test_profile_page_has_passkey_section(app):
    uid = _make_user(app); c = app.test_client(); _login_session(c, uid)
    html = c.get('/profile/').get_data(as_text=True)
    assert 'passkeySection' in html and 'passkey.js' in html
