/* home.js — Início: área de trabalho pessoal */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  PDC.pages = PDC.pages || {};
  const { h, folderIcon, folderVariant } = PDC.util;
  const { Store, ui } = PDC;

  PDC.pages.home = function () {
    const st = Store.state();
    const total = st.cards.length;
    const got = st.cards.filter((c) => c.acquired).length;
    const pct = total ? Math.round((got / total) * 100) : 0;
    const on = Math.round(pct / 5);

    /* Banner de dados de exemplo */
    const notice = Store.hasSamples()
      ? h('div', { class: 'notice' },
          ui.tag('exemplo', 'butter'),
          h('p', {}, 'Você está vendo dados de exemplo para conhecer o site. Eles não são seus e podem ser apagados.'),
          h('button', {
            class: 'btn btn--sm', type: 'button',
            onclick: async () => {
              const ok = await ui.confirm({ title: 'Remover exemplos', message: 'Apagar todos os dados de exemplo? O que você cadastrou continua salvo.', confirmLabel: 'Remover exemplos', danger: true });
              if (ok) { Store.removeSamples(); ui.toast('Exemplos removidos'); }
            }
          }, 'Remover exemplos'))
      : null;

    /* Progresso geral (sem divisão por idol) */
    const progress = ui.windowFrame({ title: 'progresso-da-wishlist' },
      total
        ? h('div', { class: 'stack' },
            h('div', { class: 'progress-big' },
              h('span', { class: 'progress-big__n' }, String(got)),
              h('span', { class: 'progress-big__of' }, 'de ' + total + ' photocards conquistados')),
            h('div', { class: 'meter', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': 'Progresso da wishlist' },
              Array.from({ length: 20 }, (_, i) => h('i', { class: i < on ? 'is-on' : '' }))),
            h('p', { class: 'muted' }, pct + '% da wishlist' + (total - got ? ' · faltam ' + (total - got) : ' · tudo conquistado')))
        : ui.emptyState('Sua wishlist ainda está vazia', 'Crie uma pasta para um idol e cadastre os photocards que você quer ter.',
            h('a', { class: 'btn btn--soft', href: '#/wishlist' }, 'Ir para a Wishlist')));

    /* Conquistas recentes */
    const recent = st.cards.filter((c) => c.acquired).sort((a, b) => (b.acquiredAt || 0) - (a.acquiredAt || 0)).slice(0, 6);
    const conquests = ui.windowFrame({ title: 'conquistas' },
      recent.length
        ? h('div', { class: 'stack' },
            h('div', { class: 'recent' }, recent.map((c) =>
              h('a', { href: '#/wishlist/' + c.idolId, title: c.name, 'aria-label': 'Conquistado: ' + c.name },
                c.image ? h('img', { src: c.image, alt: '' }) : null))),
            h('p', { class: 'dim', style: 'font-size:13px' }, 'Últimos photocards marcados como conquistados.'))
        : h('p', { class: 'muted' }, 'Quando você marcar um photocard como conquistado, ele aparece aqui.'));

    /* Atalhos para as wishlists (só nomes, sem quantidades por integrante) */
    const wishlists = h('section', { class: 'desk' },
      h('h2', { class: 'section-title' }, 'Wishlists'),
      h('div', { class: 'desk-icons' },
        st.idols.map((idol, i) =>
          h('a', { class: 'folder-tile', href: '#/wishlist/' + idol.id },
            folderIcon(folderVariant(i), 60),
            h('span', { class: 'folder-tile__name' }, idol.name))),
        h('a', { class: 'folder-tile folder-tile--new', href: '#/wishlist' },
          folderIcon('open', 60),
          h('span', { class: 'folder-tile__name' }, st.idols.length ? 'Todas as pastas' : 'Criar primeira pasta'))));

    /* CEGs: acesso rápido + compras em andamento */
    const open = st.cegs.filter((c) => !c.stages.delivery.done).sort((a, b) => b.updatedAt - a.updatedAt);
    const cegs = ui.windowFrame({
      title: 'minhas-cegs',
      flush: true,
      actions: [
        h('button', { class: 'btn btn--sm btn--soft', type: 'button', onclick: () => PDC.pages.openCegForm() }, 'Nova compra'),
        h('a', { class: 'btn btn--sm', href: '#/cegs' }, 'Ver todas')
      ],
      status: open.length ? [open.length + (open.length === 1 ? ' compra em andamento' : ' compras em andamento')] : null
    },
      open.length
        ? h('div', { class: 'rows' }, open.slice(0, 6).map((c) => {
            const next = Store.nextPending(c);
            return h('a', { class: 'row', href: '#/cegs/' + c.id },
              h('div', { class: 'row__main' },
                h('div', { class: 'row__title' }, c.name),
                h('div', { class: 'row__meta' }, next ? 'próxima etapa: ' + next.label : '')),
              h('span', { class: 'pips', role: 'img', 'aria-label': Store.doneCount(c) + ' de 6 etapas concluídas' },
                Store.STAGES.map((s) => h('i', { class: 'pip' + (c.stages[s.key].done ? ' is-done' : '') }))));
          }))
        : h('div', { style: 'padding:24px' }, h('p', { class: 'muted' }, st.cegs.length ? 'Nenhuma compra em andamento. Tudo foi entregue.' : 'Você ainda não registrou nenhuma compra de CEG.')));

    const el = h('div', { class: 'page' },
      ui.pageHead('Início'),
      notice,
      h('div', { class: 'home-grid' }, progress, conquests),
      wishlists,
      cegs);

    return { el, section: 'home', title: 'Início', crumbs: [{ label: 'Início' }] };
  };
})();
