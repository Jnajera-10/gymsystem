import re
import pytest
from app import create_app
from database.db import db


@pytest.fixture
def client():
    app = create_app()
    app.config['TESTING'] = True            # CSRF queda ACTIVO (a propósito)
    with app.app_context():
        db.create_all()
    with app.test_client() as c:
        yield c


def _token(html):
    return re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)


def test_login_form_includes_token(client):
    r = client.get('/auth/login')
    assert r.status_code == 200
    assert _token(r.get_data(as_text=True))


def test_post_without_token_is_rejected(client):
    r = client.post('/auth/login', data={'username': 'x', 'password': 'y'})
    assert r.status_code == 302                      # el handler redirige, no procesa
    with client.session_transaction() as s:
        assert 'user_id' not in s


def test_post_with_token_is_processed(client):
    t = _token(client.get('/auth/login').get_data(as_text=True))
    r = client.post('/auth/login', data={'username': 'nadie', 'password': 'mala', 'csrf_token': t})
    assert r.status_code == 200                      # llegó a la lógica: "usuario incorrecto"
    assert 'incorrectos' in r.get_data(as_text=True)


def test_json_api_without_token_returns_400_json(client):
    with client.session_transaction() as s:
        s['user_id'] = 1
        s['user_role'] = 'admin'
    r = client.post('/api/face/lookup', json={})
    assert r.status_code == 400
    assert r.get_json()['ok'] is False


def test_json_api_with_header_token_passes_csrf(client):
    with client.session_transaction() as s:
        s['user_id'] = 1
        s['user_role'] = 'admin'
    page = client.get('/auth/login').get_data(as_text=True)   # cualquier página con token
    t = _token(page)
    r = client.post('/api/face/lookup', json={}, headers={'X-CSRFToken': t})
    assert r.status_code != 400 or 'Sesión de seguridad' not in (r.get_json() or {}).get('error', '')


# ── Webhook de Telegram ─────────────────────────────────────────────
def test_webhook_rejects_when_secret_not_configured(client, monkeypatch):
    monkeypatch.setattr('routes.telegram_routes.WEBHOOK_SECRET', '')
    r = client.post('/telegram/webhook', json={'message': {'chat': {'id': 1}, 'text': '/resumen'}})
    assert r.status_code == 403


def test_webhook_rejects_wrong_secret(client, monkeypatch):
    monkeypatch.setattr('routes.telegram_routes.WEBHOOK_SECRET', 's3cret')
    r = client.post('/telegram/webhook', json={'message': {'chat': {'id': 1}, 'text': '/resumen'}},
                    headers={'X-Telegram-Bot-Api-Secret-Token': 'otro'})
    assert r.status_code == 403


def test_webhook_accepts_correct_secret_without_csrf_token(client, monkeypatch):
    monkeypatch.setattr('routes.telegram_routes.WEBHOOK_SECRET', 's3cret')
    monkeypatch.setattr('routes.telegram_routes.AUTHORIZED_CHAT_ID', '999')
    r = client.post('/telegram/webhook', json={'message': {'chat': {'id': 1}, 'text': '/resumen'}},
                    headers={'X-Telegram-Bot-Api-Secret-Token': 's3cret'})
    assert r.status_code == 200                      # chat no autorizado: ignora en silencio


# ── Rutas públicas y arranque ───────────────────────────────────────
def test_health_is_public_for_uptimerobot(client):
    """UptimeRobot no tiene sesión: /health debe responder 200, no redirigir al login."""
    for method in (client.get, client.head):
        r = method('/health')
        assert r.status_code == 200, f'{method.__name__} /health -> {r.status_code}'


def test_create_all_retries_after_concurrent_start(monkeypatch):
    """Simula la carrera de Render: el primer create_all falla y el reintento funciona."""
    from sqlalchemy.exc import IntegrityError
    import app as app_module
    calls = {'n': 0}
    real = app_module.db.create_all

    def flaky():
        calls['n'] += 1
        if calls['n'] == 1:
            raise IntegrityError('CREATE TABLE ...', {}, Exception('pg_type_typname_nsp_index'))
        return real()

    monkeypatch.setattr(app_module.time if hasattr(app_module, 'time') else __import__('time'), 'sleep', lambda *_: None)
    monkeypatch.setattr(app_module.db, 'create_all', flaky)
    create_app()                                   # no debe lanzar
    assert calls['n'] >= 2
