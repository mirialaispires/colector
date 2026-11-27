/* auth.js — tela de entrar / criar conta */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  const { h, logo } = PDC.util;

  /* Mostra a tela de acesso e resolve com { email } quando a pessoa entra. */
  function show() {
    return new Promise((resolve) => {
      let mode = 'login';
      const emailIn = h('input', { class: 'input', id: 'auth-email', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, maxlength: '120' });
      const passIn = h('input', { class: 'input', id: 'auth-pass', type: 'password', required: true, minlength: '8', maxlength: '200' });
      const pass2In = h('input', { class: 'input', id: 'auth-pass2', type: 'password', autocomplete: 'new-password', maxlength: '200' });
      const pass2Field = h('div', { class: 'field', hidden: true }, h('label', { class: 'field__label', for: 'auth-pass2' }, 'Repita a senha'), pass2In);
      const hint = h('p', { class: 'field__hint' });
      const warn = h('p', { class: 'auth__warn', hidden: true }, 'Guarde seu e-mail e sua senha: por enquanto não há recuperação de senha.');
      const err = h('p', { class: 'auth__error', role: 'alert' });
      const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Entrar');
      const tabLogin = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true' }, 'Entrar');
      const tabReg = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false' }, 'Criar conta');

      function setMode(m) {
        mode = m;
        const reg = m === 'register';
        tabLogin.setAttribute('aria-pressed', String(!reg));
        tabReg.setAttribute('aria-pressed', String(reg));
        pass2Field.hidden = !reg;
        warn.hidden = !reg;
        pass2In.required = reg;
        passIn.autocomplete = reg ? 'new-password' : 'current-password';
        submit.textContent = reg ? 'Criar conta' : 'Entrar';
        hint.textContent = reg ? 'Mínimo de 8 caracteres.' : '';
        err.textContent = '';
      }
      tabLogin.addEventListener('click', () => setMode('login'));
      tabReg.addEventListener('click', () => setMode('register'));

      const form = h('form', { class: 'stack', novalidate: true },
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Acesso' }, tabLogin, tabReg),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'auth-email' }, 'E-mail'), emailIn),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'auth-pass' }, 'Senha'), passIn, hint),
        pass2Field, warn, err, submit);

      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        err.textContent = '';
        const email = emailIn.value.trim();
        const pw = passIn.value;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Informe um e-mail válido.'; emailIn.focus(); return; }
        if (pw.length < 8) { err.textContent = 'A senha precisa ter pelo menos 8 caracteres.'; passIn.focus(); return; }
        if (mode === 'register' && pw !== pass2In.value) { err.textContent = 'As senhas não são iguais.'; pass2In.focus(); return; }
        submit.disabled = true;
        try {
          const user = mode === 'register' ? await PDC.api.register(email, pw) : await PDC.api.login(email, pw);
          resolve(user);
        } catch (e) {
          err.textContent = e.message;
          submit.disabled = false;
        }
      });

      setMode('login');
      document.getElementById('root').replaceChildren(
        h('main', { class: 'auth' },
          h('div', { class: 'auth__brand' }, logo(44), h('span', { class: 'brand__name' }, 'colector')),
          h('section', { class: 'window auth__win' },
            h('div', { class: 'window__bar' },
              h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
              h('span', { class: 'window__title' }, 'acesso')),
            h('div', { class: 'window__body' }, form))));
      emailIn.focus();
    });
  }

  PDC.auth = { show };
})();
