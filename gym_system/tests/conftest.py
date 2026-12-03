"""
Aísla los tests de la base de datos real (Neon/producción).
Debe ejecutarse ANTES de importar config/app: Config lee el entorno al importarse.
"""
import os
import tempfile

os.environ['DATABASE_URL'] = 'sqlite:///' + os.path.join(tempfile.gettempdir(), 'gym_system_test.db')
os.environ['SECRET_KEY'] = 'test-secret-key'
os.environ.pop('FLASK_ENV', None)

import config  # noqa: E402
config.Config.SQLALCHEMY_ENGINE_OPTIONS = {}   # sslmode/timezone de Postgres no aplican a SQLite
