/* api.js — conversa com o servidor (conta, sessão e dados). Sem servidor, o site cai no modo local (somente este navegador). */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});

  async function request(method, path, body) {
    const json = body === undefined ? null : JSON.stringify(body);
    let res;
    try {
      res = await fetch('api/' + path, {
        method, credentials: 'same-origin',
        headers: json ? { 'Content-Type': 'application/json' } : undefined,
        body: json,
        keepalive: !!json && json.length < 60000   // deixa o envio terminar mesmo se a aba fechar
      });
    } catch (e) {
      const err = new Error('Sem conexão com o servidor.');
      err.offline = true;
      throw err;
    }
    let data = null;
    try { data = await res.json(); } catch (_) { /* resposta sem JSON */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || 'Erro ao falar com o servidor.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const api = {
    mode: 'local',   // 'remote' quando há servidor com contas

    /* Há servidor? (responde JSON em /api/me, mesmo que seja 401) */
    async detect() {
      try {
        const res = await fetch('api/me', { credentials: 'same-origin' });
        const type = res.headers.get('content-type') || '';
        api.mode = type.includes('application/json') && (res.status === 200 || res.status === 401) ? 'remote' : 'local';
      } catch (_) {
        api.mode = 'local';
      }
      return api.mode;
    },
    me: () => request('GET', 'me').catch((e) => { if (e.status === 401) return null; throw e; }),
    register: (email, password) => request('POST', 'register', { email, password }),
    login: (email, password) => request('POST', 'login', { email, password }),
    requestPasswordReset: (email) => request('POST', 'password-reset/request', { email }),
    completePasswordReset: (token, password) => request('POST', 'password-reset/complete', { token, password }),
    logout: () => request('POST', 'logout', {}),
    getState: () => request('GET', 'state'),
    getRev: () => request('GET', 'rev'),
    sync: (changes) => request('POST', 'sync', changes)
  };

  PDC.api = api;
})();
