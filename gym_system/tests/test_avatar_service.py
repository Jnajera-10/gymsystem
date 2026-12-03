"""Pruebas de AvatarService (sin Flask ni base de datos real).

    python -m unittest tests/test_avatar_service.py        (o:  pytest tests/test_avatar_service.py)
"""
import json
import os
import sys
import types
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, ROOT)


# ── Dobles mínimos de `database.db` y del modelo ─────────────────────
class FakeRow:
    def __init__(self, user_id, config):
        self.user_id, self.config = user_id, config


class FakeSession:
    def __init__(self):
        self.rows, self.commits, self.rollbacks, self.gets = {}, 0, 0, 0
        self.boom = False

    def get(self, model, pk):
        self.gets += 1
        if self.boom:
            raise RuntimeError('db caída')
        return self.rows.get(pk)

    def add(self, row):    self.rows[row.user_id] = row
    def delete(self, row): self.rows.pop(row.user_id, None)
    def commit(self):      self.commits += 1
    def rollback(self):    self.rollbacks += 1


fake_db = types.SimpleNamespace(session=FakeSession())
# Los dobles se instalan solo mientras se importa AvatarService y luego se
# restauran, para no contaminar a los demás tests (que usan la BD real/SQLite).
_STUBBED = ('database', 'database.db', 'database.models', 'database.models.avatar')
_SAVED = {k: sys.modules.get(k) for k in _STUBBED}
sys.modules['database'] = types.ModuleType('database')
sys.modules['database.db'] = types.SimpleNamespace(db=fake_db)
sys.modules['database.models'] = types.ModuleType('database.models')
sys.modules['database.models.avatar'] = types.SimpleNamespace(UserAvatar=FakeRow)

from services.avatar_service import AvatarService as S  # noqa: E402

for _k, _v in _SAVED.items():
    if _v is None:
        sys.modules.pop(_k, None)
    else:
        sys.modules[_k] = _v


class SanitizeTests(unittest.TestCase):
    def test_no_dict_devuelve_defaults(self):
        for raw in (None, 'x', 5, [], ['a']):
            self.assertEqual(S.sanitize(raw), S.default_config())

    def test_valores_fuera_de_lista_se_descartan(self):
        cfg = S.sanitize({'hair_style': 'machete', 'top': '<script>', 'item': 3, 'skin': '#123456'})
        d = S.default_config()
        self.assertEqual((cfg['hair_style'], cfg['top'], cfg['item'], cfg['skin']),
                         (d['hair_style'], d['top'], d['item'], d['skin']))

    def test_colores_solo_hex6(self):
        bad = ['red', '#fff', '#12345', '#1234567', 'javascript:1', '#gggggg', 7, None]
        for b in bad:
            self.assertEqual(S.sanitize({'hair_color': b})['hair_color'], S.default_config()['hair_color'], b)
        self.assertEqual(S.sanitize({'hair_color': '#AbCdEf'})['hair_color'], '#abcdef')

    def test_logo_solo_booleano(self):
        self.assertIs(S.sanitize({'logo': False})['logo'], False)
        self.assertIs(S.sanitize({'logo': 'no'})['logo'], True)     # no-bool → por defecto

    def test_claves_extra_no_pasan(self):
        self.assertNotIn('evil', S.sanitize({'evil': 'x', '__proto__': {}}))

    def test_idempotente_y_completa(self):
        once = S.sanitize({'hair_style': 'afro', 'top_color': '#00ff00'})
        self.assertEqual(S.sanitize(once), once)
        self.assertEqual(set(once), set(S.default_config()))

    def test_default_depende_del_rol(self):
        self.assertEqual(S.default_config('admin')['top_color'], '#111111')
        self.assertEqual(S.default_config('recepcionista')['top_color'], '#ff5a2b')

    def test_los_defaults_son_validos(self):
        for role in ('admin', 'recepcionista', None):
            d = S.default_config(role)
            self.assertEqual(S.sanitize(d, role), d)

    def test_toda_opcion_tiene_etiqueta(self):
        for key, vals in S.OPTIONS.items():
            for v in vals:
                self.assertIn(v, S.LABELS, f'{key}={v} sin etiqueta')


class DbTests(unittest.TestCase):
    def setUp(self):
        fake_db.session = FakeSession()
        import services.avatar_service as mod
        mod.db = fake_db

    def test_get_state_una_sola_consulta(self):
        S.get_state(1, 'admin')
        self.assertEqual(fake_db.session.gets, 1)

    def test_sin_fila(self):
        cfg, saved = S.get_state(1, 'admin')
        self.assertFalse(saved)
        self.assertEqual(cfg, S.default_config('admin'))

    def test_guardar_y_leer(self):
        out = S.save_config(7, {'hair_style': 'rizado', 'beard': 'barba', 'x': 1}, 'recepcionista')
        self.assertEqual(out['hair_style'], 'rizado')
        cfg, saved = S.get_state(7, 'recepcionista')
        self.assertTrue(saved)
        self.assertEqual(cfg, out)
        self.assertEqual(fake_db.session.commits, 1)

    def test_json_danado_no_rompe(self):
        fake_db.session.rows[3] = FakeRow(3, '{no es json')
        cfg, saved = S.get_state(3, 'admin')
        self.assertTrue(saved)
        self.assertEqual(cfg, S.default_config('admin'))

    def test_config_guardada_manipulada_se_sanea_al_leer(self):
        fake_db.session.rows[4] = FakeRow(4, json.dumps({'top': 'hack', 'hair_color': 'red'}))
        cfg, _ = S.get_state(4, 'admin')
        self.assertEqual(cfg['top'], S.default_config()['top'])
        self.assertEqual(cfg['hair_color'], S.default_config()['hair_color'])

    def test_error_de_bd_no_tumba_el_dashboard(self):
        fake_db.session.boom = True
        cfg, saved = S.get_state(1, 'admin')
        self.assertEqual((cfg, saved), (S.default_config('admin'), False))
        self.assertEqual(fake_db.session.rollbacks, 1)

    def test_delete_for_user(self):
        S.save_config(9, {}, 'admin')
        self.assertTrue(S.delete_for_user(9))
        self.assertFalse(S.has_saved(9))
        self.assertFalse(S.delete_for_user(9))

    def test_client_payload(self):
        p = S.client_payload(1, 'admin')
        for k in ('config', 'defaults', 'options', 'skins', 'labels', 'palettes', 'saved'):
            self.assertIn(k, p)
        json.dumps(p)       # debe ser serializable para |tojson


if __name__ == '__main__':
    unittest.main()
