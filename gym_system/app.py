import os
from flask import Flask
from config import Config
from flask_wtf.csrf import CSRFProtect, CSRFError
from database.db import db

# Protección CSRF global: todo POST/PUT/PATCH/DELETE exige un token válido
# (campo oculto 'csrf_token' en formularios o header 'X-CSRFToken' en fetch;
# base.html inyecta el header automáticamente en todos los fetch same-origin).
csrf = CSRFProtect()


def _create_tables_safely(app):
    """db.create_all() tolerante a arranques simultáneos.

    En un despliegue de Render pueden coincidir dos instancias (la nueva y la que
    se reinicia). Si ambas crean una tabla nueva a la vez, Postgres lanza
    UniqueViolation en pg_type y la app muere en el arranque. Se evita así:
      1) en PostgreSQL se serializa con un advisory lock transaccional;
      2) si aun así falla, se reintenta (la otra instancia ya creó la tabla).
    """
    import time
    from sqlalchemy import text
    from sqlalchemy.exc import IntegrityError, OperationalError, ProgrammingError

    def _once():
        if db.engine.dialect.name == 'postgresql':
            with db.engine.begin() as conn:
                conn.execute(text('SELECT pg_advisory_xact_lock(5150001)'))
                db.metadata.create_all(bind=conn)
        else:
            db.create_all()

    for attempt in range(3):
        try:
            _once()
            return
        except (IntegrityError, ProgrammingError, OperationalError) as exc:
            db.session.rollback()
            app.logger.warning('[startup] create_all falló (intento %s/3): %s', attempt + 1, exc.__class__.__name__)
            time.sleep(1 + attempt)
    _once()      # último intento: si falla, que se vea el error real

def create_app():
    app = Flask(__name__)
    app.config.from_object(Config)
    db.init_app(app)
    csrf.init_app(app)

    from routes.auth_routes import auth_bp
    from routes.user_routes import user_bp
    from routes.client_routes import client_bp
    from routes.membership_routes import membership_bp
    from routes.payment_routes import payment_bp
    from routes.attendance_routes import attendance_bp
    from routes.inventory_routes import inventory_bp
    from routes.sales_routes import sales_bp
    from routes.dashboard_routes import dashboard_bp
    from routes.reports_routes import reports_bp
    from routes.notification_routes import notification_bp
    from routes.settings_routes import settings_bp
    from routes.backup_routes import backup_bp
    from routes.audit_routes import audit_bp
    from routes.health_routes import health_bp
    from routes.email_test_routes import email_test_bp
    from routes.profile_routes import profile_bp
    from routes.expense_routes import expense_bp
    from routes.delete_request_routes import dr_bp  # ← faltaba, causaba 404
    from routes.telegram_routes import telegram_bp
    from routes.face_routes import face_bp
    from routes.assistant_routes import assistant_bp
    from routes.avatar_routes import avatar_bp          # 🧍 Personaje 3D
    from routes.passkey_routes import passkey_bp        # 🔐 Face ID / huella

    for bp in [auth_bp, user_bp, client_bp, membership_bp, payment_bp,
               attendance_bp, inventory_bp, sales_bp, dashboard_bp,
               reports_bp, notification_bp, settings_bp, backup_bp, audit_bp,
               health_bp, email_test_bp, profile_bp, expense_bp, dr_bp,
               telegram_bp, face_bp, assistant_bp, avatar_bp, passkey_bp]:
        app.register_blueprint(bp)

    # El webhook de Telegram lo llama Telegram (sin sesión ni token CSRF).
    # Se protege con su propio secreto: ver routes/telegram_routes.py
    csrf.exempt(telegram_bp)

    # ── Protección global: redirige al login si no hay sesión ───────────
    # Las rutas públicas permitidas son solo las de autenticación y health.
    @app.before_request
    def require_login():
        from flask import session, redirect, url_for, request
        PUBLIC_ENDPOINTS = {
            'auth.login',
            'auth.logout',
            'auth.forgot_password',
            'health.health',           # UptimeRobot: mantiene viva la app y dispara los jobs diarios
            'static',
            'pwa_manifest',            # app instalable (PWA): el navegador los pide sin sesión
            'pwa_sw',
            'pwa_offline',
            'telegram.telegram_webhook',
            'passkey.login_options',   # login con Face ID / huella (aún sin sesión)
            'passkey.login_verify',
        }
        if request.endpoint in PUBLIC_ENDPOINTS:
            return None
        if 'user_id' not in session:
            return redirect(url_for('auth.login'))

    @app.errorhandler(CSRFError)
    def csrf_error(e):
        from flask import request, session, redirect, url_for, flash, jsonify
        app.logger.warning('[csrf] %s en %s %s', e.description, request.method, request.path)
        wants_json = request.is_json or request.headers.get('X-Requested-With') == 'XMLHttpRequest' \
            or request.path.startswith(('/api/', '/assistant/', '/avatar/', '/passkey/'))
        if wants_json:
            return jsonify({'ok': False, 'error': 'Sesión de seguridad vencida. Recarga la página e inténtalo de nuevo.'}), 400
        flash('Tu sesión de seguridad venció. Inténtalo de nuevo.', 'warning')
        if 'user_id' not in session:
            return redirect(url_for('auth.login'))
        return redirect(request.referrer or url_for('dashboard.index'))

    # ── PWA: permite instalar Body-Fit como app en el celular ───────────
    @app.route('/manifest.webmanifest')
    def pwa_manifest():
        from flask import send_from_directory
        resp = send_from_directory(app.static_folder, 'manifest.webmanifest',
                                   mimetype='application/manifest+json')
        resp.headers['Cache-Control'] = 'no-cache'
        return resp

    @app.route('/sw.js')
    def pwa_sw():
        # Debe servirse desde la raíz para que controle todo el sitio (scope "/").
        from flask import send_from_directory
        resp = send_from_directory(app.static_folder, 'sw.js',
                                   mimetype='application/javascript')
        resp.headers['Cache-Control'] = 'no-cache'
        resp.headers['Service-Worker-Allowed'] = '/'
        return resp

    @app.route('/offline')
    def pwa_offline():
        from flask import render_template
        return render_template('errors/offline.html')

    @app.errorhandler(404)
    def not_found(e):
        from flask import render_template
        return render_template('errors/404.html'), 404

    @app.errorhandler(500)
    def server_error(e):
        from flask import render_template
        return render_template('errors/500.html'), 500

    with app.app_context():
        _create_tables_safely(app)

        # ── Migración automática: columnas de reconocimiento facial ──────
        # Idempotente (IF NOT EXISTS); corre en cada arranque para que no
        # haga falta entrar a la Shell de Render ni correr comandos manuales.
        try:
            from sqlalchemy import text as _text
            with db.engine.connect() as _conn:
                _conn.execute(_text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS face_embedding TEXT"))
                _conn.execute(_text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS face_registered_at TIMESTAMP"))
                _conn.execute(_text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS biometric_consent BOOLEAN DEFAULT FALSE"))
                _conn.execute(_text("ALTER TABLE clients ADD COLUMN IF NOT EXISTS biometric_consent_at TIMESTAMP"))
                _conn.commit()
        except Exception:
            pass

        # ── Migración automática: columnas de congelar membresía ─────────
        try:
            from sqlalchemy import text as _text2
            with db.engine.connect() as _conn2:
                _conn2.execute(_text2("ALTER TABLE payments ADD COLUMN IF NOT EXISTS is_frozen BOOLEAN DEFAULT FALSE"))
                _conn2.execute(_text2("ALTER TABLE payments ADD COLUMN IF NOT EXISTS frozen_at DATE"))
                _conn2.execute(_text2("ALTER TABLE payments ADD COLUMN IF NOT EXISTS frozen_days_total INTEGER DEFAULT 0"))
                _conn2.commit()
        except Exception:
            pass

        # ── Migración automática: quién registró pagos/ventas + cliente libre ──
        # Usa inspect() para que funcione igual en PostgreSQL y SQLite.
        try:
            from sqlalchemy import text as _t3, inspect as _insp3
            _insp = _insp3(db.engine)
            _wanted = {
                'payments': [('created_by', 'INTEGER')],
                'sales':    [('created_by', 'INTEGER'),
                             ('customer_name', 'VARCHAR(150)')],
            }
            for _table, _cols in _wanted.items():
                _existing = {c['name'] for c in _insp.get_columns(_table)}
                for _col, _type in _cols:
                    if _col not in _existing:
                        with db.engine.connect() as _c3:
                            _c3.execute(_t3(f"ALTER TABLE {_table} ADD COLUMN {_col} {_type}"))
                            _c3.commit()
        except Exception as _e3:
            print(f'[migración created_by/customer_name] {_e3}')

        # ── Migración automática: payment_method VARCHAR(30) → VARCHAR(120) ──
        # Necesario porque los pagos divididos (ej. "efectivo:50000|nequi:30000")
        # pueden superar 30 caracteres. Se ejecuta en cada arranque; es
        # idempotente (no hace nada si la columna ya es VARCHAR(120) o mayor).
        try:
            from sqlalchemy import text, inspect
            inspector = inspect(db.engine)
            columns = inspector.get_columns('payments')
            payment_method_col = next(
                (c for c in columns if c['name'] == 'payment_method'), None
            )
            current_length = getattr(payment_method_col['type'], 'length', None) \
                if payment_method_col else None
            if current_length is not None and current_length < 120:
                with db.engine.connect() as conn:
                    conn.execute(text(
                        "ALTER TABLE payments ALTER COLUMN payment_method TYPE VARCHAR(120)"
                    ))
                    conn.commit()
        except Exception:
            # No bloquear el arranque de la app si la migración falla
            # (ej. tabla aún no existe en el primer deploy).
            pass

    return app

application = create_app()

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    application.run(host='0.0.0.0', port=port, debug=False)
