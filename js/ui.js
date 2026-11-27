/* ui.js — janelas, modais, formulários, toast */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  const { h, icon, uid } = PDC.util;

  function dots() {
    return h('span', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  }

  /* Janela: barra de título + corpo + barra de status opcional */
  function windowFrame(opts, ...body) {
    return h('section', { class: 'window' },
      h('div', { class: 'window__bar' },
        dots(),
        h('span', { class: 'window__title' }, opts.title),
        opts.actions ? h('div', { class: 'window__actions' }, opts.actions) : null),
      h('div', { class: 'window__body' + (opts.flush ? ' window__body--flush' : '') }, body),
      opts.status ? h('div', { class: 'window__status' }, [].concat(opts.status).map((s) => h('span', {}, s))) : null);
  }

  function pageHead(title, subtitle, actions) {
    return h('header', { class: 'page-head' },
      h('div', {}, h('h1', {}, title), subtitle ? h('p', {}, subtitle) : null),
      actions && actions.length ? h('div', { class: 'page-head__actions' }, actions) : null);
  }

  function tag(text, kind) {
    return h('span', { class: 'tag' + (kind ? ' tag--' + kind : '') }, text);
  }

  function emptyState(title, text, action) {
    return h('div', { class: 'empty' },
      h('p', { class: 'empty__title' }, title),
      text ? h('p', {}, text) : null,
      action || null);
  }

  /* ---------- Modal (usa <dialog>) ---------- */
  function openModal(opts) {
    const dlg = h('dialog', { class: 'modal', 'aria-label': opts.title });
    const close = () => dlg.close();
    const inner = [
      h('div', { class: 'modal__body' }, opts.body),
      opts.footer ? h('div', { class: 'modal__footer' }, opts.footer(close)) : null
    ];
    const content = opts.onSubmit
      ? h('form', {
          class: 'modal__form',
          onsubmit: (e) => {
            e.preventDefault();
            const r = opts.onSubmit(new FormData(e.target));
            if (r !== false) close();
          }
        }, inner)
      : h('div', { class: 'modal__form' }, inner);

    dlg.append(
      h('div', { class: 'window__bar' },
        dots(),
        h('span', { class: 'window__title' }, opts.title),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Fechar', onclick: close }, icon('close', 16))),
      content);
    dlg.addEventListener('close', () => {
      dlg.remove();
      if (opts.onClose) opts.onClose();
    });
    document.body.append(dlg);
    dlg.showModal();
    return { close, el: dlg };
  }

  function confirm(opts) {
    return new Promise((resolve) => {
      let result = false;
      openModal({
        title: opts.title || 'Confirmar',
        body: h('p', { class: 'modal__text' }, opts.message),
        footer: (close) => [
          h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'),
          h('button', {
            class: 'btn ' + (opts.danger ? 'btn--danger-solid' : 'btn--primary'), type: 'button',
            onclick: () => { result = true; close(); }
          }, opts.confirmLabel || 'Confirmar')
        ],
        onClose: () => resolve(result)
      });
    });
  }

  /* ---------- Formulários ---------- */
  function field(label, control, hint) {
    const id = 'f' + uid();
    control.id = id;
    return h('div', { class: 'field' },
      h('label', { class: 'field__label', for: id }, label),
      control,
      hint ? h('span', { class: 'field__hint' }, hint) : null);
  }

  function group(label, control, hint) {
    return h('fieldset', { class: 'field field--group' },
      h('legend', { class: 'field__label' }, label),
      control,
      hint ? h('span', { class: 'field__hint' }, hint) : null);
  }

  function input(name, value, attrs) {
    return h('input', Object.assign({ class: 'input', type: 'text', name, value: value === null || value === undefined ? '' : value }, attrs || {}));
  }

  function select(name, options, value) {
    return h('select', { class: 'select', name },
      options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  }

  function segmented(name, options, value) {
    return h('div', { class: 'segmented', role: 'radiogroup' },
      options.map((o) => h('label', {},
        h('input', { type: 'radio', name, value: o.value, checked: o.value === value }),
        h('span', {}, o.label))));
  }

  function checkbox(name, label, checked) {
    return h('label', { class: 'check' }, h('input', { type: 'checkbox', name, checked: !!checked }), h('span', {}, label));
  }

  /* ---------- Toast ---------- */
  let host = null;
  function toast(text) {
    if (!host) {
      host = h('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
      document.body.append(host);
    }
    const t = h('div', { class: 'toast' }, text);
    host.append(t);
    setTimeout(() => t.remove(), 2600);
  }

  /* ---------- Imagem: reduz tamanho sem distorcer nem filtrar ---------- */
  async function fileToDataURL(file, maxSide) {
    maxSide = maxSide || 900;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = () => rej(new Error('Não foi possível ler esta imagem. Tente JPG ou PNG.'));
        i.src = url;
      });
      const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale);
      const hgt = Math.round(img.naturalHeight * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = hgt;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, hgt);
      ctx.drawImage(img, 0, 0, w, hgt);
      return canvas.toDataURL('image/jpeg', 0.88);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  PDC.ui = { windowFrame, pageHead, tag, emptyState, openModal, confirm, field, group, input, select, segmented, checkbox, toast, fileToDataURL };
})();
