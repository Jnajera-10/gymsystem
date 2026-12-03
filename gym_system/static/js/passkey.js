/* Passkeys (WebAuthn): Face ID / huella / Windows Hello.
 * Expone window.Passkey = { supported, login(), register(nombre) }.
 * Usa el token CSRF del <meta name="csrf-token"> en cada POST. */
(function () {
  'use strict';

  var supported = !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);

  function b64uToBuf(s) {
    s = s.replace(/-/g, '+').replace(/_/g, '/');
    s += '='.repeat((4 - (s.length % 4)) % 4);
    var bin = atob(s), buf = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    return buf.buffer;
  }

  function bufToB64u(buf) {
    var bytes = new Uint8Array(buf), s = '';
    for (var i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function csrf() {
    var m = document.querySelector('meta[name="csrf-token"]');
    return m ? m.content : '';
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-CSRFToken': csrf(), 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return { ok: false, error: 'Respuesta inválida del servidor.' }; })
        .then(function (data) { data._status = r.status; return data; });
    });
  }

  function friendly(err) {
    if (err && err.name === 'NotAllowedError') return 'Cancelaste o se agotó el tiempo. Inténtalo de nuevo.';
    if (err && err.name === 'InvalidStateError') return 'Este dispositivo ya está registrado.';
    if (err && err.name === 'SecurityError') return 'Este sitio debe abrirse con https para usar huella / Face ID.';
    return (err && err.message) || 'No se pudo completar la operación.';
  }

  // ── Iniciar sesión ──
  function login() {
    return post('/passkey/login/options').then(function (opts) {
      if (opts.ok === false) throw new Error(opts.error || 'No se pudo iniciar.');
      opts.challenge = b64uToBuf(opts.challenge);
      return navigator.credentials.get({ publicKey: opts });
    }).then(function (cred) {
      var r = cred.response;
      return post('/passkey/login/verify', {
        id: cred.id,
        rawId: bufToB64u(cred.rawId),
        type: cred.type,
        authenticatorAttachment: cred.authenticatorAttachment || null,
        clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
        response: {
          authenticatorData: bufToB64u(r.authenticatorData),
          clientDataJSON: bufToB64u(r.clientDataJSON),
          signature: bufToB64u(r.signature),
          userHandle: r.userHandle ? bufToB64u(r.userHandle) : null
        }
      });
    }).then(function (res) {
      if (!res.ok) throw new Error(res.error || 'No se pudo verificar.');
      try { localStorage.setItem('bf-passkey', '1'); } catch (e) {}
      return res;
    });
  }

  // ── Registrar este dispositivo (requiere sesión iniciada) ──
  function register(deviceName) {
    return post('/passkey/register/options').then(function (opts) {
      if (opts.ok === false) throw new Error(opts.error || 'No se pudo iniciar el registro.');
      opts.challenge = b64uToBuf(opts.challenge);
      opts.user.id = b64uToBuf(opts.user.id);
      (opts.excludeCredentials || []).forEach(function (c) { c.id = b64uToBuf(c.id); });
      return navigator.credentials.create({ publicKey: opts });
    }).then(function (cred) {
      var r = cred.response;
      return post('/passkey/register/verify', {
        device_name: deviceName || '',
        credential: {
          id: cred.id,
          rawId: bufToB64u(cred.rawId),
          type: cred.type,
          authenticatorAttachment: cred.authenticatorAttachment || null,
          clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
          response: {
            clientDataJSON: bufToB64u(r.clientDataJSON),
            attestationObject: bufToB64u(r.attestationObject),
            transports: r.getTransports ? r.getTransports() : []
          }
        }
      });
    }).then(function (res) {
      if (!res.ok) throw new Error(res.error || 'No se pudo registrar.');
      try { localStorage.setItem('bf-passkey', '1'); } catch (e) {}
      return res;
    });
  }

  function remove(id) { return post('/passkey/' + id + '/delete'); }

  window.Passkey = { supported: supported, login: login, register: register, remove: remove, friendly: friendly };
})();
