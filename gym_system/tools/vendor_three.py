#!/usr/bin/env python3
"""Descarga Three.js r128 a static/vendor/three/ y calcula su hash SRI.

Uso (desde la carpeta gym_system, con internet):
    python tools/vendor_three.py

Después de ejecutarlo:
  • El sitio usa SU PROPIO archivo (más rápido y funciona aunque el CDN falle).
  • Si prefieres seguir con el CDN pero con verificación, copia el hash que
    imprime este script en config.py:   AVATAR_THREE_SRI = 'sha384-...'
    (el hash debe corresponder al archivo de cdnjs; este script verifica que
    coincide con el de jsDelivr antes de guardarlo).

Three.js es software libre (licencia MIT): se guarda también su LICENSE.
"""
import base64
import hashlib
import os
import sys
import urllib.request

VERSION = '0.128.0'
SOURCES = {
    'three.min.js': f'https://cdn.jsdelivr.net/npm/three@{VERSION}/build/three.min.js',
    'LICENSE':      f'https://cdn.jsdelivr.net/npm/three@{VERSION}/LICENSE',
}
CDNJS = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'
DEST = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'static', 'vendor', 'three')


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'bodyfit-vendor/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def sri(data):
    return 'sha384-' + base64.b64encode(hashlib.sha384(data).digest()).decode()


def main():
    os.makedirs(DEST, exist_ok=True)
    blobs = {name: fetch(url) for name, url in SOURCES.items()}
    js = blobs['three.min.js']
    if b'REVISION' not in js or b'128' not in js[:2000]:
        sys.exit('El archivo descargado no parece Three.js r128. No se guardó nada.')

    try:                                    # contraste con el otro CDN
        other = fetch(CDNJS)
        if sri(other) != sri(js):
            sys.exit('cdnjs y jsDelivr entregan archivos distintos. No se guardó nada.')
    except OSError as e:
        print(f'(aviso) no pude contrastar con cdnjs: {e}')

    for name, data in blobs.items():
        with open(os.path.join(DEST, name), 'wb') as f:
            f.write(data)

    print('Guardado en', os.path.normpath(DEST))
    print('SRI:', sri(js))
    print("config.py  →  AVATAR_THREE_SRI = '%s'" % sri(js))


if __name__ == '__main__':
    main()
