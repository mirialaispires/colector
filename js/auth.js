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
      const warn = h('p', { class: 'auth__warn', hidden: true }, 'Se esquecer a senha, use a recuperação por e-mail.');
      const err = h('p', { class: 'auth__error', role: 'alert' });
      const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Entrar');
      const tabLogin = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'true' }, 'Entrar');
      const tabReg = h('button', { class: 'chip', type: 'button', 'aria-pressed': 'false' }, 'Criar conta');
      const forgotLink = h('button', { class: 'link-strong', type: 'button' }, 'Esqueci minha senha');
      const forgotEmail = h('input', { class: 'input', id: 'auth-forgot-email', type: 'email', autocomplete: 'email', inputmode: 'email', required: true, maxlength: '120' });
      const forgotStatus = h('p', { class: 'field__hint', role: 'status', 'aria-live': 'polite' });
      const forgotError = h('p', { class: 'auth__error', role: 'alert' });
      const forgotSubmit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Enviar link');
      const backToLogin = h('button', { class: 'btn', type: 'button' }, 'Voltar para entrar');
      const forgotForm = h('form', { class: 'stack', hidden: true, novalidate: true },
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'auth-forgot-email' }, 'E-mail cadastrado'), forgotEmail),
        forgotStatus, forgotError, forgotSubmit, backToLogin);
      const windowTitle = h('span', { class: 'window__title' }, 'acesso');
      const windowBody = h('div', { class: 'window__body' });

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
        forgotLink.hidden = reg;
        err.textContent = '';
      }
      tabLogin.addEventListener('click', () => setMode('login'));
      tabReg.addEventListener('click', () => setMode('register'));
      forgotLink.addEventListener('click', () => {
        forgotEmail.value = emailIn.value.trim();
        forgotStatus.textContent = '';
        forgotError.textContent = '';
        form.hidden = true;
        forgotForm.hidden = false;
        windowTitle.textContent = 'recuperação';
        forgotEmail.focus();
      });
      backToLogin.addEventListener('click', () => {
        forgotForm.hidden = true;
        form.hidden = false;
        windowTitle.textContent = 'acesso';
        emailIn.focus();
      });

      const form = h('form', { class: 'stack', novalidate: true },
        h('div', { class: 'chips', role: 'group', 'aria-label': 'Acesso' }, tabLogin, tabReg),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'auth-email' }, 'E-mail'), emailIn),
        h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'auth-pass' }, 'Senha'), passIn, hint, forgotLink),
        pass2Field, warn, err, submit);
      forgotForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        forgotStatus.textContent = '';
        forgotError.textContent = '';
        const email = forgotEmail.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
          forgotError.textContent = 'Informe um e-mail válido.';
          forgotEmail.focus();
          return;
        }
        forgotSubmit.disabled = true;
        try {
          const result = await PDC.api.requestPasswordReset(email);
          forgotStatus.textContent = result.message;
        } catch (e) {
          forgotError.textContent = e.message;
        } finally {
          forgotSubmit.disabled = false;
        }
      });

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
              windowTitle),
            windowBody)));
      windowBody.replaceChildren(form, forgotForm);
      emailIn.focus();
    });
  }

  function reset(token) {
    const newPassword = h('input', { class: 'input', id: 'reset-new-password', type: 'password', autocomplete: 'new-password', minlength: '8', maxlength: '200', required: true });
    const confirmPassword = h('input', { class: 'input', id: 'reset-confirm-password', type: 'password', autocomplete: 'new-password', minlength: '8', maxlength: '200', required: true });
    const error = h('p', { class: 'auth__error', role: 'alert' });
    const status = h('p', { class: 'field__hint', role: 'status', 'aria-live': 'polite' });
    const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salvar nova senha');
    const form = h('form', { class: 'stack', novalidate: true },
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'reset-new-password' }, 'Nova senha'), newPassword,
        h('span', { class: 'field__hint' }, 'Use de 8 a 200 caracteres.')),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'reset-confirm-password' }, 'Repita a nova senha'), confirmPassword),
      status, error, submit);

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      error.textContent = '';
      status.textContent = '';
      if (newPassword.value.length < 8 || newPassword.value.length > 200) {
        error.textContent = 'A senha precisa ter entre 8 e 200 caracteres.';
        newPassword.focus();
        return;
      }
      if (newPassword.value !== confirmPassword.value) {
        error.textContent = 'As senhas não são iguais.';
        confirmPassword.focus();
        return;
      }
      submit.disabled = true;
      try {
        const result = await PDC.api.completePasswordReset(token, newPassword.value);
        newPassword.value = '';
        confirmPassword.value = '';
        form.replaceChildren(
          h('p', { class: 'field__hint', role: 'status' }, result.message),
          h('button', { class: 'btn btn--primary', type: 'button', onclick: () => {
            history.replaceState(null, '', location.pathname + location.search);
            location.reload();
          } }, 'Voltar para entrar'));
        history.replaceState(null, '', location.pathname + location.search);
      } catch (e) {
        error.textContent = e.message;
        submit.disabled = false;
      }
    });

    document.getElementById('root').replaceChildren(
      h('main', { class: 'auth' },
        h('div', { class: 'auth__brand' }, logo(44), h('span', { class: 'brand__name' }, 'colector')),
        h('section', { class: 'window auth__win' },
          h('div', { class: 'window__bar' },
            h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
            h('span', { class: 'window__title' }, 'redefinir senha')),
          h('div', { class: 'window__body' }, form))));
    newPassword.focus();
  }

  PDC.auth = { show, reset };
})();
