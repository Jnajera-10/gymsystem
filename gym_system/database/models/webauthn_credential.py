from datetime import datetime

import pytz
from sqlalchemy.orm import backref

from database.db import db

BOGOTA = pytz.timezone('America/Bogota')


def _now():
    # La BD guarda DateTime sin zona (hora de Bogotá), igual que el resto de modelos.
    return datetime.now(BOGOTA).replace(tzinfo=None)


class WebAuthnCredential(db.Model):
    """Passkey (Face ID / huella / Windows Hello) registrada por un usuario.

    Solo se guarda la LLAVE PÚBLICA. La llave privada y los datos biométricos
    nunca salen del dispositivo de la persona.
    """
    __tablename__ = 'webauthn_credentials'

    id = db.Column(db.Integer, primary_key=True)
    user_id = db.Column(db.Integer, db.ForeignKey('users.id', ondelete='CASCADE'),
                        nullable=False, index=True)
    credential_id = db.Column(db.String(512), unique=True, nullable=False)  # base64url
    public_key = db.Column(db.Text, nullable=False)                         # base64url (COSE)
    sign_count = db.Column(db.Integer, nullable=False, default=0)
    transports = db.Column(db.String(120))                                  # "internal,hybrid"
    device_name = db.Column(db.String(80))
    created_at = db.Column(db.DateTime, default=_now)
    last_used_at = db.Column(db.DateTime)

    user = db.relationship(
        'User', backref=backref('passkeys', cascade='all, delete-orphan', lazy='dynamic'))

    def to_dict(self):
        return {
            'id': self.id,
            'device_name': self.device_name or 'Dispositivo',
            'created_at': self.created_at.strftime('%d/%m/%Y %H:%M') if self.created_at else '',
            'last_used_at': self.last_used_at.strftime('%d/%m/%Y %H:%M') if self.last_used_at else 'Nunca',
        }
