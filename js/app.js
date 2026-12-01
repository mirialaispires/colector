/* app.js — shell, navegação e inicialização */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  const { h, icon, folderIcon, folderVariant, logo } = PDC.util;
  const { Store } = PDC;

  let crumbsEl, sidebarEl, mainEl, tabbarEl, userEl;

  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    if (parts[0] === 'wishlist') return parts[1] ? { name: 'idol', id: parts[1] } : { name: 'wishlist' };
    if (parts[0] === 'cegs') return parts[1] ? { name: 'ceg', id: parts[1] } : { name: 'cegs' };
    return { name: 'home' };
  }

  function buildShell() {
    crumbsEl = h('nav', { class: 'crumbs', 'aria-label': 'Caminho' });
    sidebarEl = h('aside', { class: 'sidebar', 'aria-label': 'Navegação' });
    mainEl = h('main', { class: 'main', id: 'main', tabindex: '-1' });
    userEl = h('div', { class: 'topbar__user' });
    tabbarEl = h('nav', { class: 'tabbar', 'aria-label': 'Navegação principal' });
    document.getElementById('root').replaceChildren(
      h('div', { class: 'app' },
        h('header', { class: 'topbar' },
          h('a', { class: 'brand', href: '#/', 'aria-label': 'colector — Início' }, logo(32), h('span', { class: 'brand__name' }, 'colector')),
          crumbsEl,
          userEl),
        sidebarEl, mainEl, tabbarEl));
  }

  function paintNav(view) {
    const sec = view.section;
    const cur = (key, parentToo) => (sec === key && (!parentToo || !view.idolId) ? { 'aria-current': 'page' } : {});
    const items = [
      { key: 'home', href: '#/', label: 'Início', ico: 'home' },
      { key: 'wishlist', href: '#/wishlist', label: 'Wishlist', ico: 'folder' },
      { key: 'cegs', href: '#/cegs', label: 'Minhas CEGs', ico: 'file' }
    ];

    const nav = h('nav', { class: 'nav', 'aria-label': 'Seções' }, items.map((it) => {
      const link = h('a', Object.assign({ class: 'nav__item' + (it.key === 'wishlist' && sec === 'wishlist' && view.idolId ? ' is-parent' : ''), href: it.href, title: it.label }, cur(it.key, it.key === 'wishlist')),
        icon(it.ico, 20), h('span', { class: 'nav__label' }, it.label));
      if (it.key !== 'wishlist') return link;
      const idols = Store.state().idols;
      return h('div', {}, link,
        idols.length ? h('div', { class: 'tree' }, idols.map((idol, i) =>
          h('a', Object.assign({ class: 'tree__item', href: '#/wishlist/' + idol.id }, view.idolId === idol.id ? { 'aria-current': 'page' } : {}),
            folderIcon(view.idolId === idol.id ? 'open' : folderVariant(i), 22), h('span', {}, idol.name)))) : null);
    }));
    sidebarEl.replaceChildren(h('p', { class: 'sidebar__label' }, 'Pastas'), nav);

    tabbarEl.replaceChildren(...items.map((it) =>
      h('a', Object.assign({ href: it.href, class: it.key === 'wishlist' && sec === 'wishlist' && view.idolId ? 'is-parent' : '' }, cur(it.key, it.key === 'wishlist')),
        icon(it.ico, 22), it.key === 'cegs' ? 'CEGs' : it.label)));
  }

  function paintCrumbs(list) {
    crumbsEl.replaceChildren(...list.flatMap((c, i) => {
      const last = i === list.length - 1;
      const node = last ? h('span', { class: 'crumbs__here', 'aria-current': 'page' }, c.label) : h('a', { href: c.href }, c.label);
      return i ? [h('span', { class: 'crumbs__sep', 'aria-hidden': 'true' }, '/'), node] : [node];
    }));
  }

  function render(keepScroll) {
    const r = route();
    const view = PDC.pages[r.name](r.id);
    const y = keepScroll ? window.scrollY : 0;
    mainEl.replaceChildren(view.el);
    paintNav(view);
    paintCrumbs(view.crumbs);
    document.title = (view.title === 'Início' ? '' : view.title + ' · ') + 'colector';
    window.scrollTo(0, y);
  }

  function paintUser(email) {
    if (!email) { userEl.hidden = true; return; }
    userEl.replaceChildren(
      h('span', { class: 'topbar__email', title: email }, email),
      h('button', { class: 'btn btn--sm', type: 'button', onclick: logout }, 'Sair'));
  }

  async function logout() {
    try { await Store.flushNow(); await PDC.api.logout(); } catch (_) { /* sai mesmo assim */ }
    location.hash = '#/';
    location.reload();
  }

  async function boot() {
    try {
      let shellReady = false;
      const showPasswordReset = () => {
        if (!location.hash.startsWith('#/reset-password')) return false;
        const token = location.hash.slice('#/reset-password/'.length).split('/')[0] || '';
        PDC.auth.reset(token);
        return true;
      };
      window.addEventListener('hashchange', () => {
        if (!shellReady) showPasswordReset();
      });
      if (showPasswordReset()) return;
      await PDC.api.detect();
      if (showPasswordReset()) return;
      let user = null;
      if (PDC.api.mode === 'remote') {
        user = await PDC.api.me();
        if (showPasswordReset()) return;
        if (!user) user = await PDC.auth.show();
      }
      await Store.load();
      if (showPasswordReset()) return;
      buildShell();
      shellReady = true;
      paintUser(user && user.email);
      Store.on(() => render(true));
      window.addEventListener('hashchange', () => {
        if (showPasswordReset()) return;
        render(false);
        mainEl.focus({ preventScroll: true });
      });
      render(false);
      if (user) {
        /* Traz mudanças feitas em outro dispositivo ao voltar para a aba e de tempos em tempos */
        document.addEventListener('visibilitychange', () => { if (!document.hidden) Store.refresh(); });
        window.addEventListener('focus', () => Store.refresh());
        setInterval(() => { if (!document.hidden) Store.refresh(); }, 30000);
      }
    } catch (err) {
      console.error(err);
      document.getElementById('root').replaceChildren(h('p', { class: 'boot' }, 'Não foi possível abrir o site. Recarregue a página.'));
    }
  }

  PDC.app = { render };
  boot();
})();
