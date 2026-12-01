from database.db import db
from datetime import datetime
import pytz

BOGOTA = pytz.timezone('America/Bogota')


class UserAvatar(db.Model):
    """Personaje 3D de un usuario (admin / recepcionista).

    Tabla aparte (en vez de una columna en `users`) para no tocar la tabla de
    usuarios: db.create_all() la crea sola en el próximo arranque y el login
    nunca depende de ella. `user_id` NO es llave foránea a propósito, así que
    borrar un usuario jamás se bloquea por su personaje.
    """
    __tablename__ = 'user_avatars'

    user_id    = db.Column(db.Integer, primary_key=True)
    config     = db.Column(db.Text, nullable=False, default='{}')   # JSON validado
    updated_at = db.Column(db.DateTime, default=lambda: datetime.now(BOGOTA),
                           onupdate=lambda: datetime.now(BOGOTA))
