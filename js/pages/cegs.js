/* cegs.js — Minhas CEGs: registros de compras individuais */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  PDC.pages = PDC.pages || {};
  const { h, icon, fmtMoney, fmtDate, fmtDateTime, parseMoney, moneyToInput, todayISO } = PDC.util;
  const { Store, ui } = PDC;
  const dash = () => h('span', { class: 'dim' }, '—');
  const toBeInformed = () => h('span', { class: 'dim' }, 'a informar');

  function pipsEl(c) {
    return h('span', { class: 'pips', role: 'img', 'aria-label': Store.doneCount(c) + ' de ' + Store.STAGES.length + ' etapas concluídas' },
      Store.STAGES.map((s) => h('i', { class: 'pip' + (c.stages[s.key].done ? ' is-done' : ''), title: s.label + ': ' + (c.stages[s.key].done ? 'concluída' : 'pendente') })));
  }

  function paymentCell(c) {
    if (c.mode !== 'parcelado') return ui.tag('À vista');
    const n = c.installments.payments.length;
    const t = c.installments.total;
    return h('span', {}, ui.tag('Parcelado', 'lav'), ' ', h('span', { class: 'mono dim', style: 'font-size:12px' }, t ? n + '/' + t : n + (n === 1 ? ' paga' : ' pagas')));
  }

  /* ---------- Formulário de compra ---------- */
  function openCegForm(ceg) {
    const mode = h('div', {}, ui.segmented('mode', [{ value: 'avista', label: 'À vista' }, { value: 'parcelado', label: 'Parcelado' }], ceg ? ceg.mode : 'avista'));
    const total = ui.field('Número de parcelas', ui.input('total', ceg && ceg.installments.total ? ceg.installments.total : '', { type: 'number', min: '1', max: '99', inputmode: 'numeric' }), 'Opcional. Você registra cada parcela quando pagar.');
    const totalWrap = h('div', {}, total);
    const sync = () => { totalWrap.hidden = !mode.querySelector('input:checked') || mode.querySelector('input:checked').value !== 'parcelado'; };
    mode.addEventListener('change', sync);
    sync();

    ui.openModal({
      title: ceg ? 'Editar dados da compra' : 'Nova compra',
      body: [
        ui.field('Nome da CEG ou identificação da compra', ui.input('name', ceg ? ceg.name : '', { required: true, autofocus: true, maxlength: '120', autocomplete: 'off' })),
        ui.field('Loja ou organizadora', ui.input('store', ceg ? ceg.store : '', { maxlength: '120', autocomplete: 'off' }), 'Opcional.'),
        ui.field('Produto adquirido', ui.input('product', ceg ? ceg.product : '', { maxlength: '160', autocomplete: 'off' }), 'Opcional.'),
        ui.field('Valor da compra (R$)', ui.input('value', ceg ? moneyToInput(ceg.value) : '', { inputmode: 'decimal', placeholder: '0,00' }), 'Opcional. Preencha quando souber.'),
        ui.group('Pagamento', mode),
        totalWrap
      ],
      footer: (close) => [
        ceg ? h('button', {
          class: 'btn btn--danger spacer', type: 'button',
          onclick: async () => {
            const ok = await ui.confirm({ title: 'Excluir compra', message: 'Excluir "' + ceg.name + '" com todo o histórico? Isso não pode ser desfeito.', confirmLabel: 'Excluir compra', danger: true });
            if (ok) { Store.removeCeg(ceg.id); close(); location.hash = '#/cegs'; ui.toast('Compra excluída'); }
          }
        }, icon('trash', 15), 'Excluir') : null,
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'),
        h('button', { class: 'btn btn--primary', type: 'submit' }, ceg ? 'Salvar' : 'Registrar compra')
      ],
      onSubmit: (fd) => {
        const name = String(fd.get('name') || '').trim();
        if (!name) { ui.toast('Informe um nome para a compra'); return false; }
        const value = parseMoney(fd.get('value'));
        if (Number.isNaN(value)) { ui.toast('Valor inválido'); return false; }
        const m = fd.get('mode');
        const tt = parseInt(fd.get('total'), 10);
        const id = Store.saveCeg({
          id: ceg ? ceg.id : null, name, store: String(fd.get('store') || '').trim(), product: String(fd.get('product') || '').trim(),
          value, mode: m, total: m === 'parcelado' && tt > 0 ? tt : null
        });
        ui.toast(ceg ? 'Compra atualizada' : 'Compra registrada');
        if (!ceg) location.hash = '#/cegs/' + id;
      }
    });
  }
  PDC.pages.openCegForm = openCegForm;

  /* ---------- Atualizar etapa ---------- */
  function openStageForm(c, def) {
    const s = c.stages[def.key];
    const parcelado = def.key === 'payment' && c.mode === 'parcelado';
    const dateInput = def.dateLabel ? ui.input('date', s.date, { type: 'date' }) : null;
    const status = ui.segmented('done', [{ value: '0', label: 'Pendente' }, { value: '1', label: 'Concluída' }], s.done ? '1' : '0');
    status.addEventListener('change', () => {
      const v = status.querySelector('input:checked').value;
      if (v === '1' && dateInput && !dateInput.value) dateInput.value = todayISO();
    });

    const body = [ui.group('Situação', status)];
    if (def.cost) {
      body.push(ui.field('Valor (R$)', ui.input('value', moneyToInput(def.key === 'payment' ? c.value : s.value), { inputmode: 'decimal', placeholder: '0,00' }), 'Opcional. Preencha quando receber a cobrança.'));
    }
    if (parcelado) {
      body.push(ui.field('Número de parcelas', ui.input('total', c.installments.total || '', { type: 'number', min: '1', max: '99', inputmode: 'numeric' }), 'Opcional. Cada parcela paga é registrada no painel de parcelas.'));
    }
    if (dateInput) body.push(ui.field(def.dateLabel, dateInput, 'Opcional.'));
    if (def.code) body.push(ui.field('Código de rastreio', ui.input('code', s.code, { class: 'input input--mono', maxlength: '60', autocomplete: 'off', autocapitalize: 'characters' }), 'Opcional. Preencha quando receber o código.'));

    ui.openModal({
      title: 'Atualizar · ' + def.label,
      body,
      footer: (close) => [
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'),
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Salvar')
      ],
      onSubmit: (fd) => {
        const patch = { done: fd.get('done') === '1' };
        if (def.cost) {
          const v = parseMoney(fd.get('value'));
          if (Number.isNaN(v)) { ui.toast('Valor inválido'); return false; }
          patch.value = v;
        }
        if (parcelado) {
          const t = parseInt(fd.get('total'), 10);
          patch.total = t > 0 ? t : null;
        }
        if (def.dateLabel) patch.date = fd.get('date') || '';
        if (def.code) patch.code = String(fd.get('code') || '').trim();
        Store.updateStage(c.id, def.key, patch);
        ui.toast('Etapa atualizada');
      }
    });
  }

  /* ---------- Registrar parcela paga ---------- */
  function openPaymentForm(c) {
    ui.openModal({
      title: 'Registrar parcela paga',
      body: [
        ui.field('Data do pagamento', ui.input('date', todayISO(), { type: 'date', required: true, autofocus: true })),
        ui.field('Valor pago (R$)', ui.input('amount', '', { inputmode: 'decimal', placeholder: '0,00' }), 'Opcional.')
      ],
      footer: (close) => [
        h('button', { class: 'btn', type: 'button', onclick: close }, 'Cancelar'),
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Registrar')
      ],
      onSubmit: (fd) => {
        const amount = parseMoney(fd.get('amount'));
        if (Number.isNaN(amount)) { ui.toast('Valor inválido'); return false; }
        const date = fd.get('date');
        if (!date) { ui.toast('Informe a data'); return false; }
        Store.addPayment(c.id, { date, amount });
        ui.toast('Parcela registrada');
      }
    });
  }

  /* ---------- Exportar para Excel ---------- */
  function exportExcel() {
    const cegs = Store.state().cegs;
    if (!cegs.length) { ui.toast('Nenhuma compra para exportar'); return; }
    const st = (c, k) => (c.stages[k].done ? 'Concluída' : 'Pendente');
    const money = (v) => (v === null || v === undefined ? null : { v, money: true });

    const compras = {
      name: 'Compras',
      columns: [
        { title: 'Compra', width: 30 }, { title: 'Loja / organizadora', width: 24 }, { title: 'Produto', width: 28 },
        { title: 'Valor da compra', width: 16 }, { title: 'Modalidade', width: 13 }, { title: 'Parcelas registradas', width: 12 }, { title: 'Total de parcelas', width: 12 },
        { title: 'Pagamento da compra', width: 14 },
        { title: 'Frete internacional', width: 14 }, { title: 'Valor frete internacional', width: 16 },
        { title: 'Taxas', width: 12 }, { title: 'Valor das taxas', width: 14 },
        { title: 'Frete nacional', width: 14 }, { title: 'Valor frete nacional', width: 16 },
        { title: 'Rastreio', width: 12 }, { title: 'Código de rastreio', width: 22 },
        { title: 'Recebimento e entrega', width: 14 }, { title: 'Data de recebimento', width: 16 },
        { title: 'Atualizada em', width: 14 }
      ],
      rows: cegs.map((c) => [
        c.name, c.store, c.product, money(c.value), c.mode === 'parcelado' ? 'Parcelado' : 'À vista',
        c.mode === 'parcelado' ? c.installments.payments.length : null, c.mode === 'parcelado' ? c.installments.total : null,
        st(c, 'payment'),
        st(c, 'intl'), money(c.stages.intl.value),
        st(c, 'fees'), money(c.stages.fees.value),
        st(c, 'domestic'), money(c.stages.domestic.value),
        st(c, 'tracking'), c.stages.tracking.code,
        st(c, 'delivery'), fmtDate(c.stages.delivery.date),
        fmtDate(c.updatedAt)
      ])
    };

    const parcelas = { name: 'Parcelas pagas', columns: [{ title: 'Compra', width: 30 }, { title: 'Data do pagamento', width: 18 }, { title: 'Valor pago', width: 14 }], rows: [] };
    const historico = { name: 'Histórico', columns: [{ title: 'Compra', width: 30 }, { title: 'Data e hora', width: 18 }, { title: 'Atualização', width: 70 }], rows: [] };
    cegs.forEach((c) => {
      c.installments.payments.forEach((p) => parcelas.rows.push([c.name, fmtDate(p.date), money(p.amount)]));
      c.history.forEach((e) => historico.rows.push([c.name, fmtDateTime(e.at), e.text]));
    });

    const sheets = [compras];
    if (parcelas.rows.length) sheets.push(parcelas);
    sheets.push(historico);
    PDC.xlsx.download('minhas-cegs-' + todayISO() + '.xlsx', sheets);
    ui.toast('Arquivo exportado');
  }

  /* ---------- Página: lista de compras ---------- */
  PDC.pages.cegs = function () {
    /* Concluídas vão para o fim; o histórico preserva a data da última conclusão sem alterar dados existentes. */
    const isDone = (c) => !Store.nextPending(c);
    const doneAt = (c) => c.history.reduce((m, e) => (/marcada como concluída$/.test(e.text) && e.at > m ? e.at : m), 0) || c.updatedAt;
    const list = [...Store.state().cegs].sort((a, b) =>
      (isDone(a) - isDone(b)) || (isDone(a) ? doneAt(b) - doneAt(a) : b.updatedAt - a.updatedAt));
    const newBtn = h('button', { class: 'btn btn--primary', type: 'button', onclick: () => openCegForm() }, icon('plus', 16), 'Nova compra');
    const expBtn = h('button', { class: 'btn', type: 'button', onclick: exportExcel }, icon('download', 16), 'Exportar para Excel');

    let body;
    if (!list.length) {
      body = ui.emptyState('Nenhuma compra registrada', 'Registre uma compra para acompanhar pagamento, taxas, fretes e entrega.', h('button', { class: 'btn btn--soft', type: 'button', onclick: () => openCegForm() }, icon('plus', 16), 'Nova compra'));
    } else {
      body = h('div', {},
        h('div', { class: 'table-wrap' },
          h('table', { class: 'table table--stack' },
            h('thead', {}, h('tr', {},
              ['Compra', 'Loja / organizadora', 'Produto'].map((t) => h('th', {}, t)),
              h('th', { class: 'num' }, 'Valor'),
              ['Pagamento', 'Etapas', 'Atualizada'].map((t) => h('th', {}, t)))),
            h('tbody', {}, list.map((c) => {
              const next = Store.nextPending(c);
              return h('tr', { class: 'is-link', onclick: (e) => { if (!e.target.closest('a,button')) location.hash = '#/cegs/' + c.id; } },
                h('td', { class: 'cell-title', 'data-label': 'Compra' }, h('a', { class: 'link-strong', href: '#/cegs/' + c.id }, c.name), c.sample ? [' ', ui.tag('exemplo', 'butter')] : null),
                h('td', { 'data-label': 'Loja / organizadora' }, c.store || dash()),
                h('td', { 'data-label': 'Produto' }, c.product || dash()),
                h('td', { class: 'num', 'data-label': 'Valor' }, c.value === null ? toBeInformed() : fmtMoney(c.value)),
                h('td', { 'data-label': 'Pagamento' }, paymentCell(c)),
                h('td', { 'data-label': 'Etapas' }, h('div', {}, pipsEl(c), h('div', { class: 'cell-sub' }, next ? 'próxima: ' + next.label : 'tudo concluído'))),
                h('td', { 'data-label': 'Atualizada' }, h('span', { class: 'mono', style: 'font-size:13px' }, fmtDate(c.updatedAt))));
            })))),
        h('div', { class: 'legend' }, 'Etapas, em ordem: ' + Store.STAGES.map((s) => s.label.toLowerCase()).join(' · ') + '. Quadrado verde = concluída.'));
    }

    const el = h('div', { class: 'page' },
      ui.pageHead('Minhas CEGs', null, [newBtn, expBtn]),
      ui.windowFrame({ title: 'minhas-cegs/registros', flush: true, status: [list.length + (list.length === 1 ? ' compra' : ' compras')] }, body));
    return { el, section: 'cegs', title: 'Minhas CEGs', crumbs: [{ label: 'Início', href: '#/' }, { label: 'Minhas CEGs' }] };
  };

  /* ---------- Página: detalhe de uma compra ---------- */
  PDC.pages.ceg = function (id) {
    const c = Store.ceg(id);
    if (!c) {
      return {
        el: h('div', { class: 'page' }, ui.emptyState('Compra não encontrada', 'Ela pode ter sido excluída.', h('a', { class: 'btn', href: '#/cegs' }, 'Voltar para Minhas CEGs'))),
        section: 'cegs', title: 'Minhas CEGs', crumbs: [{ label: 'Início', href: '#/' }, { label: 'Minhas CEGs' }]
      };
    }

    const stageRows = Store.STAGES.map((def, i) => {
      const s = c.stages[def.key];
      let valueCell;
      if (def.cost) {
        const v = def.key === 'payment' ? c.value : s.value;
        valueCell = v === null ? toBeInformed() : fmtMoney(v);
      } else valueCell = dash();

      let detail;
      if (def.code) detail = s.code ? h('span', { class: 'mono' }, s.code) : dash();
      else if (def.key === 'payment' && c.mode === 'parcelado') {
        const n = c.installments.payments.length;
        detail = h('span', {}, n + (n === 1 ? ' parcela registrada' : ' parcelas registradas'), s.date ? [' · ', h('span', { class: 'mono' }, fmtDate(s.date))] : null);
      } else detail = s.date ? h('span', {}, def.key === 'delivery' ? 'recebido em ' : 'pago em ', h('span', { class: 'mono' }, fmtDate(s.date))) : dash();

      return h('tr', {},
        h('td', { class: 'cell-title', 'data-label': 'Etapa' }, h('span', { class: 'mono idx' }, String(i + 1).padStart(2, '0')), def.label),
        h('td', { 'data-label': 'Situação' }, s.done ? ui.tag('Concluída', 'mint') : ui.tag('Pendente', 'butter')),
        h('td', { class: 'num', 'data-label': 'Valor' }, valueCell),
        h('td', { 'data-label': 'Detalhe' }, detail),
        h('td', { class: 'cell-actions' }, h('button', { class: 'btn btn--sm', type: 'button', onclick: () => openStageForm(c, def) }, icon('edit', 14), 'Atualizar')));
    });

    const stages = ui.windowFrame({ title: 'etapas', flush: true, status: [Store.doneCount(c) + ' de ' + Store.STAGES.length + ' concluídas'] },
      h('div', { class: 'table-wrap' },
        h('table', { class: 'table table--stack' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Etapa'), h('th', {}, 'Situação'), h('th', { class: 'num' }, 'Valor'), h('th', {}, 'Detalhe'), h('th', {}, ''))),
          h('tbody', {}, stageRows))));

    /* Painel de parcelas (só aparece no modo parcelado) */
    let parcelas = null;
    if (c.mode === 'parcelado') {
      const pays = c.installments.payments;
      parcelas = ui.windowFrame({
        title: 'parcelas-pagas', flush: true,
        actions: [h('button', { class: 'btn btn--sm btn--soft', type: 'button', onclick: () => openPaymentForm(c) }, icon('plus', 14), 'Registrar parcela paga')],
        status: [pays.length + (c.installments.total ? ' de ' + c.installments.total : '') + (pays.length === 1 ? ' parcela registrada' : ' parcelas registradas')]
      },
        pays.length
          ? h('div', { class: 'table-wrap' },
              h('table', { class: 'table table--stack' },
                h('thead', {}, h('tr', {}, h('th', {}, 'Data'), h('th', { class: 'num' }, 'Valor pago'), h('th', {}, ''))),
                h('tbody', {}, pays.map((p) => h('tr', {},
                  h('td', { 'data-label': 'Data' }, h('span', { class: 'mono' }, fmtDate(p.date))),
                  h('td', { class: 'num', 'data-label': 'Valor pago' }, p.amount === null ? dash() : fmtMoney(p.amount)),
                  h('td', { class: 'cell-actions' }, h('button', {
                    class: 'icon-btn', type: 'button', 'aria-label': 'Remover registro de ' + fmtDate(p.date), title: 'Remover registro',
                    onclick: async () => {
                      const ok = await ui.confirm({ title: 'Remover registro', message: 'Remover o registro da parcela de ' + fmtDate(p.date) + '?', confirmLabel: 'Remover', danger: true });
                      if (ok) Store.removePayment(c.id, p.id);
                    }
                  }, icon('trash', 16))))))))
          : h('div', { style: 'padding:20px' }, h('p', { class: 'muted' }, 'Nenhuma parcela registrada ainda. Registre cada parcela quando pagar.')));
    }

    const hist = [...c.history].reverse();
    const history = ui.windowFrame({ title: 'historico', flush: true, status: [hist.length + (hist.length === 1 ? ' atualização' : ' atualizações')] },
      h('ol', { class: 'history' }, hist.map((e) => h('li', {}, h('time', {}, fmtDateTime(e.at)), h('span', {}, e.text)))));

    const meta = [c.store, c.product].filter(Boolean).join(' · ');
    const el = h('div', { class: 'page' },
      h('header', { class: 'page-head' },
        h('div', {},
          h('h1', {}, c.name, c.sample ? [' ', ui.tag('exemplo', 'butter')] : null),
          h('p', { class: 'meta-line', style: 'max-width:none' },
            meta ? meta + ' · ' : '',
            c.value === null ? 'valor a informar' : fmtMoney(c.value),
            ' · ', c.mode === 'parcelado' ? 'parcelado' : 'à vista')),
        h('div', { class: 'page-head__actions' },
          h('button', { class: 'btn btn--sm', type: 'button', onclick: () => openCegForm(c) }, icon('edit', 14), 'Editar dados'))),
      stages, parcelas, history);

    return { el, section: 'cegs', title: c.name, crumbs: [{ label: 'Início', href: '#/' }, { label: 'Minhas CEGs', href: '#/cegs' }, { label: c.name }] };
  };
})();
