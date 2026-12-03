"""
Run once after first deploy to create the admin user:
  python seed.py
"""
from app import application
from database.db import db
from database.models.user import User
from database.models.settings import GymSettings
import os
import secrets
import bcrypt

with application.app_context():
    db.create_all()

    # Create admin if not exists.
    # La contraseña NUNCA va escrita en el código: se toma de ADMIN_PASSWORD
    # o, si no existe, se genera una aleatoria y se muestra una sola vez.
    admin_plain = None
    if not User.query.filter_by(username='admin').first():
        admin_plain = os.environ.get('ADMIN_PASSWORD') or secrets.token_urlsafe(12)
        pw = bcrypt.hashpw(admin_plain.encode(), bcrypt.gensalt()).decode()
        admin = User(
            username='admin',
            email='admin@gimnasio.com',
            password_hash=pw,
            full_name='Administrador',
            role='admin',
            is_active=True
        )
        db.session.add(admin)

    # Default gym settings
    if not GymSettings.query.first():
        settings = GymSettings(
            gym_name='Mi Gimnasio',
            address='Ciudad, Colombia',
            phone='300 000 0000',
            email='info@gimnasio.com'
        )
        db.session.add(settings)

    db.session.commit()
    print("✅ Base de datos inicializada.")
    if admin_plain:
        print("👤 Usuario: admin")
        if os.environ.get('ADMIN_PASSWORD'):
            print("🔑 Contraseña: la que definiste en ADMIN_PASSWORD")
        else:
            print(f"🔑 Contraseña generada (guárdala, no se vuelve a mostrar): {admin_plain}")
        print("⚠️  Cámbiala después del primer inicio de sesión.")
    else:
        print("ℹ️  El usuario admin ya existía: no se modificó.")
