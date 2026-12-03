g# Personaje 3D — guía técnica

Personaje 3D para **admin** y **recepcionista**. Se diseña en `/avatar`, se guarda como JSON y
aparece en el dashboard (solo pantallas ≥ 768 px).

## Archivos

| Archivo | Función |
|---|---|
| `services/avatar_service.py` | **Única fuente de verdad**: opciones, etiquetas, paletas, defaults, validación (`sanitize`), acceso a BD |
| `routes/avatar_routes.py` | `GET /avatar/` (creador) · `POST /avatar/save` (JSON, máx. 4 KB, 20 guardados/min por usuario) |
| `database/models/avatar.py` | Tabla `user_avatars` (sin cambios) |
| `static/js/avatar_loader.js` | Carga Three.js (propio → cdnjs → jsDelivr) y el motor, solo cuando hace falta |
| `static/js/avatar3d.js` | Motor: construye el muñeco, animaciones, miniaturas con caché |
| `static/js/avatar_creator.js` | Interfaz del creador |
| `static/js/avatar_dashboard.js` | Personaje del dashboard (carga diferida) |
| `tools/vendor_three.py` | Descarga Three.js a `static/vendor/three/` y calcula el hash SRI |
| `tests/` | Pruebas (ver abajo) |

## Three.js propio (recomendado)

```bash
python tools/vendor_three.py     # una vez, con internet
```
Si existe `static/vendor/three/three.min.js` se usa ese archivo; si no, el CDN. Para seguir con el
CDN pero verificado, pon en `config.py` el hash que imprime el script: `AVATAR_THREE_SRI = 'sha384-…'`.
Three.js es MIT; el script guarda también su `LICENSE`.

## Agregar una opción nueva (p. ej. un peinado)

1. `AvatarService.OPTIONS` y `AvatarService.LABELS` (Python).
2. Dibujarlo en `avatar3d.js` (función de cabello/accesorio).
3. Nada más: el creador, la validación y las miniaturas lo recogen solos.

## CSRF

Hoy `/avatar/save` se protege exigiendo `application/json` + cookie `SameSite=Lax`. Si activas
`CSRFProtect`, no hay que tocar nada: la plantilla expone `<meta name="csrf-token">` y el JS ya
envía `X-CSRFToken`.

## Pruebas

```bash
python -m unittest tests/test_avatar_service.py          # validación + BD simulada
node tests/avatar_engine_smoke.js                         # motor con Three.js simulado
export NODE_PATH=$(npm root -g)                           # (Playwright instalado globalmente)
node tests/avatar_creator_browser.js                      # interfaz del creador en Chromium
node tests/avatar_loader_browser.js                       # cargador y carga diferida
```
Estas pruebas **no** comprueban cómo se ve el 3D; para eso, abrir `/avatar` en el navegador.

## Notas

* Motor sobre **Three.js r128** (fijo). Subir de versión exige cambiar `outputEncoding`,
  `convertSRGBToLinear` e intensidades de luz, y revisarlo a ojo.
* El límite de guardados es en memoria, por proceso (con varios workers de gunicorn es por worker).
* No existe borrado de usuarios (solo `deactivate`), por eso no hay filas huérfanas;
  si se agrega, llamar a `AvatarService.delete_for_user(user_id)`.
