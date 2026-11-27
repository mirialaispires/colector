/* wishlist.js — pastas por idol e catálogo de photocards */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  PDC.pages = PDC.pages || {};
  PDC.view = PDC.view || {};
  const { h, icon, folderIcon, folderVariant } = PDC.util;
  const { Store, ui } = PDC;
  const PRIO_TAG = { alta: ['★ Alta', 'rose'], media: ['Média', 'lav'], baixa: ['Baixa', null] };

  /* ---------- Modais ---------- */
  function openIdolForm(idol) {
    ui.openModal({
      title: idol ? 'Renomear pasta' : 'Nova pasta',
      body: [ui.field('Nome do idol', ui.input('name', idol ? idol.name : '', { required: true, autofocus: true, maxlength: '80', autocomplete: 'off' }))],
      footer: (close) => [
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'),
        h('button', { class: 'btn btn--primary', type: 'submit' }, idol ? 'Salvar' : 'Criar pasta')
      ],
      onSubmit: (fd) => {
        const name = String(fd.get('name') || '').trim();
        if (!name) { ui.toast('Informe o nome do idol'); return false; }
        if (idol) { Store.renameIdol(idol.id, name); ui.toast('Pasta renomeada'); }
        else { const id = Store.addIdol(name); location.hash = '#/wishlist/' + id; }
      }
    });
  }

  /* Acessório decorativo: escolha opcional, agrupada por folha; "Sem" deixa o photocard sem enfeite */
  function holderPicker(current) {
    const known = Store.HOLDERS.some((x) => x.key === current);
    const opt = (value, label, content, checked) => h('label', { class: 'holder-pick__opt', title: label },
      h('input', { type: 'radio', name: 'holder', value, checked, 'aria-label': label }),
      content);
    const root = h('div', { class: 'holder-pick', role: 'radiogroup', 'aria-label': 'Acessório' },
      h('div', { class: 'holder-pick__top' }, opt('', 'Sem acessório', h('span', { class: 'holder-pick__none' }, 'Sem'), !known)),
      Store.HOLDER_SETS.map((set) => h('section', { class: 'holder-pick__set' },
        h('p', { class: 'holder-pick__label' }, set.title),
        h('div', { class: 'holder-pick__grid' },
          Store.HOLDERS.filter((x) => x.set === set.id).map((x) =>
            opt(x.key, x.label, h('span', {}, h('img', { src: 'assets/img/' + x.file, alt: '', draggable: 'false', loading: 'lazy' })), x.key === current))))));
    /* Ao reabrir um photocard, a lista rola até o acessório já escolhido */
    if (known) setTimeout(() => {
      const el = root.querySelector('input:checked');
      if (el && root.clientHeight) root.scrollTop += el.closest('label').getBoundingClientRect().top - root.getBoundingClientRect().top - 90;
    }, 80);
    return root;
  }

  function openCardForm(opts) {
    const card = opts.card;
    let image = card ? card.image : '';
    const refs = [...new Set(Store.cardsOf(opts.idolId).map((c) => c.reference).filter(Boolean))];

    const preview = h('div', { class: 'photo-pick__preview' });
    const removeBtn = h('button', { class: 'btn btn--sm', type: 'button', onclick: () => { image = ''; paint(); } }, 'Remover foto');
    function paint() {
      preview.replaceChildren(image ? h('img', { src: image, alt: 'Prévia da foto' }) : icon('image', 26));
      removeBtn.hidden = !image;
    }
    const fileInput = h('input', {
      type: 'file', accept: 'image/*', class: 'sr-only', tabindex: '-1',
      onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try { image = await ui.fileToDataURL(f); paint(); } catch (err) { ui.toast(err.message); }
        e.target.value = '';
      }
    });
    paint();

    const refInput = ui.input('reference', card ? card.reference : '', { list: 'refs-list', maxlength: '120', autocomplete: 'off' });
    const body = [
      ui.group('Foto do photocard', h('div', { class: 'photo-pick' },
        preview,
        h('div', { class: 'photo-pick__side' },
          fileInput,
          h('button', { class: 'btn', type: 'button', onclick: () => fileInput.click() }, icon('image', 16), 'Escolher foto'),
          removeBtn,
          h('span', { class: 'field__hint' }, 'A foto mantém a proporção original.')))),
      ui.field('Nome ou identificação', ui.input('name', card ? card.name : '', { required: true, autofocus: true, maxlength: '120', autocomplete: 'off' })),
      h('div', {}, ui.field('Álbum ou referência', refInput, 'Opcional.'),
        h('datalist', { id: 'refs-list' }, refs.map((r) => h('option', { value: r })))),
      ui.field('Categoria', ui.select('category', categoryOptions(card), card ? card.category : (opts.defaultCategory || Store.categories()[0] || ''))),
      ui.group('Prioridade', ui.segmented('priority', Store.PRIORITIES.map((p) => ({ value: p.key, label: p.label })), card ? card.priority : 'media')),
      ui.group('Acessório', holderPicker(card ? card.holder : null)),
      card ? ui.checkbox('acquired', 'Já conquistei este photocard', card.acquired) : null
    ];

    ui.openModal({
      title: card ? 'Editar photocard' : 'Novo photocard',
      body,
      footer: (close) => [
        card ? h('button', {
          class: 'btn btn--danger spacer', type: 'button',
          onclick: async () => {
            const ok = await ui.confirm({ title: 'Excluir photocard', message: 'Excluir "' + card.name + '" da wishlist?', confirmLabel: 'Excluir', danger: true });
            if (ok) { Store.removeCard(card.id); close(); ui.toast('Photocard excluído'); }
          }
        }, icon('trash', 15), 'Excluir') : null,
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'),
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salvar')
      ],
      onSubmit: (fd) => {
        const name = String(fd.get('name') || '').trim();
        if (!name) { ui.toast('Informe o nome do photocard'); return false; }
        Store.saveCard({
          id: card ? card.id : null, idolId: opts.idolId, image, name,
          reference: String(fd.get('reference') || '').trim(),
          category: fd.get('category'), priority: fd.get('priority'),
          acquired: card ? fd.get('acquired') === 'on' : false,
          holder: fd.get('holder') || null
        });
        ui.toast('Photocard salvo');
      }
    });
  }

  /* Opções do campo Categoria: as da lista + "Sem categoria" quando o photocard (ou a lista) está sem */
  function categoryOptions(card) {
    const list = Store.categories().slice();
    if ((card && !list.includes(card.category)) || !list.length) list.push(card ? card.category : '');
    return list.map((c) => ({ value: c, label: c || 'Sem categoria' }));
  }

  /* ---------- Photocard ---------- */
  function holderEl(card) {
    const x = card.holder && Store.HOLDERS.find((o) => o.key === card.holder);
    return x ? h('span', { class: 'pc__holder', 'aria-hidden': 'true' }, h('img', { src: 'assets/img/' + x.file, alt: '', draggable: 'false' })) : null;
  }

  function cardEl(card) {
    const [ptext, pkind] = PRIO_TAG[card.priority] || PRIO_TAG.media;
    return h('article', { class: 'pc' + (card.acquired ? ' is-acquired' : '') },
      h('div', { class: 'pc__frame' },
        h('button', { class: 'pc__img', type: 'button', 'aria-label': 'Editar ' + card.name, onclick: () => openCardForm({ idolId: card.idolId, card }) },
          card.image ? h('img', { src: card.image, alt: card.name, loading: 'lazy', draggable: 'false' }) : h('span', { class: 'pc__ph' }, icon('image', 28))),
        holderEl(card),
        h('button', {
          class: 'pc__check', type: 'button', 'aria-pressed': String(card.acquired),
          'aria-label': card.acquired ? 'Conquistado — desmarcar ' + card.name : 'Marcar como conquistado: ' + card.name,
          title: card.acquired ? 'Conquistado' : 'Marcar como conquistado',
          onclick: () => ui.toast(Store.toggleAcquired(card.id) ? 'Photocard conquistado' : 'Voltou para a lista de desejos')
        }, icon('check', 17))),
      h('div', { class: 'pc__cap' },
        h('span', { class: 'pc__name' }, card.name),
        ui.tag(ptext, pkind)));
  }

  /* ---------- Seção: categorias da wishlist (adicionar e excluir) ---------- */
  function categoriesWindow() {
    const list = Store.categories();
    const nameIn = ui.input('category-name', '', { maxlength: '40', autocomplete: 'off', placeholder: 'Nova categoria', 'aria-label': 'Nome da nova categoria' });
    const form = h('form', {
      class: 'cat-add',
      onsubmit: (e) => {
        e.preventDefault();
        const problem = Store.addCategory(nameIn.value);
        if (problem) { ui.toast(problem); nameIn.focus(); } else ui.toast('Categoria adicionada');
      }
    }, nameIn, h('button', { class: 'btn btn--soft', type: 'submit' }, icon('plus', 16), 'Adicionar'));

    const rows = list.length
      ? h('ul', { class: 'cat-list' }, list.map((name) => {
          const n = Store.cardsInCategory(name);
          return h('li', { class: 'cat-row' },
            h('span', { class: 'cat-row__name' }, name),
            h('span', { class: 'cat-row__n' }, n + (n === 1 ? ' item' : ' itens')),
            h('button', {
              class: 'icon-btn', type: 'button', title: 'Excluir categoria', 'aria-label': 'Excluir categoria ' + name,
              onclick: async () => {
                const ok = await ui.confirm({
                  title: 'Excluir categoria',
                  message: n
                    ? 'Excluir "' + name + '"? Os ' + n + (n === 1 ? ' photocard continua' : ' photocards continuam') + ' na wishlist, como "Sem categoria".'
                    : 'Excluir a categoria "' + name + '"?',
                  confirmLabel: 'Excluir', danger: true
                });
                if (ok) { Store.removeCategory(name); ui.toast('Categoria excluída'); }
              }
            }, icon('trash', 16)));
        }))
      : h('p', { class: 'cat-empty' }, 'Nenhuma categoria. Adicione a primeira.');

    return ui.windowFrame({ title: 'categorias', status: [list.length + (list.length === 1 ? ' categoria' : ' categorias')] },
      h('div', { class: 'stack' }, rows, form));
  }

  /* ---------- Página: pastas de idols ---------- */
  PDC.pages.wishlist = function () {
    const idols = Store.state().idols;
    const el = h('div', { class: 'page' },
      ui.pageHead('Wishlist'),
      ui.windowFrame({ title: 'wishlist', flush: true, status: [idols.length + (idols.length === 1 ? ' pasta' : ' pastas')] },
        h('div', { class: 'folder-grid', style: 'padding:20px' },
          idols.map((idol, i) => {
            const n = Store.cardsOf(idol.id).length;
            return h('a', { class: 'folder-tile', href: '#/wishlist/' + idol.id },
              folderIcon(folderVariant(i), 72),
              h('span', { class: 'folder-tile__name' }, idol.name),
              h('span', { class: 'folder-tile__meta' }, n + (n === 1 ? ' item' : ' itens')));
          }),
          h('button', { class: 'folder-tile folder-tile--new', type: 'button', onclick: () => openIdolForm() },
            icon('plus', 28), h('span', { class: 'folder-tile__name' }, 'Nova pasta')))),
      categoriesWindow());
    return { el, section: 'wishlist', title: 'Wishlist', crumbs: [{ label: 'Início', href: '#/' }, { label: 'Wishlist' }] };
  };

  /* ---------- Página: wishlist de um idol ---------- */
  PDC.pages.idol = function (id) {
    const idol = Store.idol(id);
    if (!idol) {
      return {
        el: h('div', { class: 'page' }, ui.emptyState('Pasta não encontrada', 'Ela pode ter sido excluída.', h('a', { class: 'btn', href: '#/wishlist' }, 'Voltar para a Wishlist'))),
        section: 'wishlist', title: 'Wishlist', crumbs: [{ label: 'Início', href: '#/' }, { label: 'Wishlist' }]
      };
    }
    const vs = (PDC.view[id] = PDC.view[id] || { cat: 'all', filter: 'all' });
    const rerender = () => PDC.app.render(true);
    const all = Store.cardsOf(id);
    const got = all.filter((c) => c.acquired).length;

    if (vs.cat !== 'all' && !Store.categories().includes(vs.cat) && !(vs.cat === '' && all.some((c) => c.category === ''))) vs.cat = 'all';   // categoria excluída
    const shown = all.filter((c) =>
      (vs.cat === 'all' || c.category === vs.cat) &&
      (vs.filter === 'all' || (vs.filter === 'faltam' && !c.acquired) || (vs.filter === 'conquistados' && c.acquired) || (vs.filter === 'prioridade' && c.priority === 'alta')));

    /* Agrupa por referência (e por categoria na aba "Todas") */
    const groups = new Map();
    shown.forEach((c) => {
      const key = (vs.cat === 'all' ? c.category + '||' : '') + (c.reference || '');
      if (!groups.has(key)) groups.set(key, { category: c.category, reference: c.reference, cards: [] });
      groups.get(key).cards.push(c);
    });
    const ordered = [...groups.values()];
    const catOrder = (c) => { const i = Store.categories().indexOf(c); return i < 0 ? 9999 : i; };
    if (vs.cat === 'all') ordered.sort((a, b) => catOrder(a.category) - catOrder(b.category));

    const tabList = Store.categories().map((c) => ({ key: c, label: c }));
    if (all.some((c) => !Store.categories().includes(c.category))) tabList.push({ key: '', label: 'Sem categoria' });
    const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Categorias' },
      [{ key: 'all', label: 'Todas' }].concat(tabList).map((t) => {
        const n = t.key === 'all' ? all.length : all.filter((c) => c.category === t.key).length;
        return h('button', { class: 'tab', type: 'button', role: 'tab', 'aria-selected': String(vs.cat === t.key), onclick: () => { vs.cat = t.key; rerender(); } },
          t.label, h('span', { class: 'tab__n' }, String(n)));
      }));

    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar' },
      [['all', 'Todos'], ['faltam', 'Faltam'], ['conquistados', 'Conquistados'], ['prioridade', '★ Prioridade alta']].map(([k, label]) =>
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(vs.filter === k), onclick: () => { vs.filter = k; rerender(); } }, label)));

    const addBtn = h('button', { class: 'btn btn--primary', type: 'button', onclick: () => openCardForm({ idolId: id, defaultCategory: vs.cat === 'all' ? null : vs.cat }) }, icon('plus', 16), 'Adicionar photocard');

    let content;
    if (!all.length) {
      content = ui.emptyState('Esta pasta está vazia', 'Adicione o primeiro photocard que você quer ter.', h('button', { class: 'btn btn--soft', type: 'button', onclick: () => openCardForm({ idolId: id }) }, icon('plus', 16), 'Adicionar photocard'));
    } else if (!ordered.length) {
      content = ui.emptyState('Nenhum photocard aqui', 'Troque a categoria ou o filtro para ver outros itens.');
    } else {
      content = h('div', { class: 'catalog' }, ordered.map((g) =>
        h('section', { class: 'group' },
          h('div', { class: 'group-label' },
            h('span', { class: 'group-label__name' }, g.reference || 'Sem referência'),
            vs.cat === 'all' ? ui.tag(g.category || 'Sem categoria') : null,
            h('span', { class: 'group-label__n' }, String(g.cards.length))),
          h('div', { class: 'pc-grid' }, g.cards.map(cardEl)))));
    }

    const win = ui.windowFrame({
      title: 'wishlist/' + idol.name, flush: true,
      status: [all.length + (all.length === 1 ? ' item' : ' itens'), got + (got === 1 ? ' conquistado' : ' conquistados')]
    },
      h('div', { style: 'padding:12px 16px 0' }, tabs),
      h('div', { class: 'toolbar' }, chips, addBtn),
      content);

    const el = h('div', { class: 'page' },
      ui.pageHead(idol.name, null, [
        h('button', { class: 'btn btn--sm', type: 'button', onclick: () => openIdolForm(idol) }, icon('edit', 14), 'Renomear'),
        h('button', {
          class: 'btn btn--sm btn--danger', type: 'button',
          onclick: async () => {
            const n = all.length;
            const ok = await ui.confirm({ title: 'Excluir pasta', message: 'Excluir a pasta "' + idol.name + '"' + (n ? ' e os ' + n + (n === 1 ? ' photocard' : ' photocards') + ' dentro dela' : '') + '? Isso não pode ser desfeito.', confirmLabel: 'Excluir pasta', danger: true });
            if (ok) { Store.removeIdol(id); location.hash = '#/wishlist'; ui.toast('Pasta excluída'); }
          }
        }, icon('trash', 14), 'Excluir pasta')
      ]),
      win);

    return { el, section: 'wishlist', idolId: id, title: idol.name, crumbs: [{ label: 'Início', href: '#/' }, { label: 'Wishlist', href: '#/wishlist' }, { label: idol.name }] };
  };
})();
