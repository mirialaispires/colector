/* store.js — estado, persistência local (IndexedDB) e ações */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});
  const { uid, todayISO, isoDaysAgo, fmtMoney, fmtDate, sampleCardImage } = PDC.util;

  const DEFAULT_CATEGORIES = ['Álbuns', 'Eras', 'Coleções', 'POBs', 'Lucky Draws', 'Fansigns'];
  const PRIORITIES = [
    { key: 'alta', label: 'Alta' },
    { key: 'media', label: 'Média' },
    { key: 'baixa', label: 'Baixa' }
  ];
  /* Acessórios decorativos dos photocards: PNGs em assets/img/holders/<folha>-NN.png.
     A chave salva no photocard (ex.: "botao-04") nunca muda; folhas novas só acrescentam itens. */
  const HOLDER_SETS = [
    { id: 'ceramica', title: 'Cerâmica', one: 'Cerâmica', count: 23 },
    { id: 'botao', title: 'Botões', one: 'Botão', count: 28 },
    { id: 'papelaria', title: 'Papelaria', one: 'Papelaria', count: 29 },
    { id: 'curativos', title: 'Curativos', one: 'Curativo', count: 16 },
    { id: 'comidas', title: 'Comidas', one: 'Comida', count: 27 },
    { id: 'adesivos', title: 'Adesivos', one: 'Adesivo', count: 16 },
    { id: 'selos', title: 'Selos', one: 'Selo', count: 14 }
  ];
  const HOLDERS = HOLDER_SETS.flatMap((set) => Array.from({ length: set.count }, (_, i) => {
    const key = set.id + '-' + String(i + 1).padStart(2, '0');
    return { key, set: set.id, file: 'holders/' + key + '.png', label: set.one + ' ' + (i + 1) };
  }));
  const STAGES = [
    { key: 'payment', label: 'Pagamento da compra', cost: true, dateLabel: 'Data do pagamento' },
    { key: 'intl', label: 'Frete internacional', cost: true, dateLabel: 'Data do pagamento' },
    { key: 'fees', label: 'Taxas', cost: true, dateLabel: 'Data do pagamento' },
    { key: 'domestic', label: 'Frete nacional', cost: true, dateLabel: 'Data do pagamento' },
    { key: 'tracking', label: 'Rastreio', code: true },
    { key: 'delivery', label: 'Recebimento e entrega', dateLabel: 'Data de recebimento' }
  ];

  const DB_NAME = 'personal-desktop-collector';
  const STORE = 'kv';
  const KEY = 'state';

  let state = null;
  const listeners = new Set();
  let saveTimer = null;
  let dbPromise = null;

  /* ---------- Persistência ---------- */
  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error('IndexedDB indisponível'));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('bloqueado'));
      });
    }
    return dbPromise;
  }

  async function readPersisted() {
    try {
      const db = await openDb();
      return await new Promise((res, rej) => {
        const r = db.transaction(STORE).objectStore(STORE).get(KEY);
        r.onsuccess = () => res(r.result || null);
        r.onerror = () => rej(r.error);
      });
    } catch (e) {
      try {
        const raw = localStorage.getItem(KEY);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }
  }

  async function writeLocal() {
    try {
      const db = await openDb();
      await new Promise((res, rej) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(state, KEY);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
        tx.onabort = () => rej(tx.error);
      });
    } catch (e) {
      try {
        localStorage.setItem(KEY, JSON.stringify(state));
      } catch (_) {
        if (PDC.ui) PDC.ui.toast('Não foi possível salvar neste navegador.');
      }
    }
  }

  /* ---------- Sincronização com o servidor (contas) ---------- */
  const TABLES = ['idols', 'cards', 'cegs'];
  let remote = false;
  let rev = 0;
  let snap = { idols: new Map(), cards: new Map(), cegs: new Map() };
  let snapMeta = '{}';
  let syncing = false;
  let retryTimer = null;

  function takeSnapshot() {
    TABLES.forEach((t) => { snap[t] = new Map(state[t].map((x) => [x.id, JSON.stringify(x)])); });
    snapMeta = JSON.stringify(state.meta);
  }

  function adopt(server) {
    state = { version: 1, meta: server.meta || { seeded: false }, idols: server.idols || [], cards: server.cards || [], cegs: server.cegs || [] };
    rev = server.rev;
    takeSnapshot();
  }

  async function pull() {
    adopt(await PDC.api.getState());
    emit();
  }

  /* Envia só o que mudou desde o último envio (inclusões, alterações e remoções). */
  async function syncRemote() {
    if (syncing) return;
    syncing = true;
    let needsPull = false;
    try {
      for (;;) {
        const upsert = {}, remove = {}, sent = {};
        let any = false;
        TABLES.forEach((t) => {
          upsert[t] = []; remove[t] = []; sent[t] = new Map();
          const seen = new Set();
          for (const x of state[t]) {
            seen.add(x.id);
            const j = JSON.stringify(x);
            if (snap[t].get(x.id) !== j) { upsert[t].push(x); sent[t].set(x.id, j); any = true; }
          }
          for (const id of snap[t].keys()) if (!seen.has(id)) { remove[t].push(id); any = true; }
        });
        const metaNow = JSON.stringify(state.meta);
        const metaChanged = metaNow !== snapMeta;
        if (!any && !metaChanged) break;
        const r = await PDC.api.sync({ upsert, remove, meta: metaChanged ? state.meta : undefined });
        TABLES.forEach((t) => {
          sent[t].forEach((j, id) => snap[t].set(id, j));
          remove[t].forEach((id) => snap[t].delete(id));
        });
        if (metaChanged) snapMeta = metaNow;
        if (r.rev !== rev + 1) needsPull = true;   // alguém (outro dispositivo) gravou no meio
        rev = r.rev;
      }
      if (needsPull) await pull();
    } catch (e) {
      if (e.status === 401) {
        if (PDC.ui) PDC.ui.toast('Sua sessão expirou. Entre novamente.');
        setTimeout(() => location.reload(), 1500);
      } else {
        if (PDC.ui) PDC.ui.toast('Sem conexão: vamos tentar salvar de novo.');
        clearTimeout(retryTimer);
        retryTimer = setTimeout(syncRemote, 6000);
      }
    } finally {
      syncing = false;
    }
  }

  /* Busca novidades de outros dispositivos (só se não houver nada por enviar) */
  async function refresh() {
    if (!remote || saveTimer || syncing) return;
    try {
      const r = await PDC.api.getRev();
      if (r.rev !== rev && !saveTimer && !syncing) await pull();
    } catch (_) { /* sem rede: tenta de novo depois */ }
  }

  async function flushNow() {
    if (!remote) return;
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    while (syncing) await new Promise((r) => setTimeout(r, 50));
    await syncRemote();
  }

  async function clearLocal() {
    try {
      const db = await openDb();
      await new Promise((res) => { const tx = db.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(KEY); tx.oncomplete = res; tx.onerror = res; });
    } catch (_) { /* nada a limpar */ }
    try { localStorage.removeItem(KEY); } catch (_) { /* nada a limpar */ }
  }

  function writePersisted() {
    return remote ? syncRemote() : writeLocal();
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveTimer = null; writePersisted(); }, 250);
  }

  function flush() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
      writePersisted();
    }
  }
  window.addEventListener('pagehide', flush);

  function emit() {
    listeners.forEach((fn) => fn());
  }
  function commit() {
    scheduleSave();
    emit();
  }

  /* ---------- Estado inicial ---------- */
  function blank() {
    return { version: 1, meta: { seeded: false }, idols: [], cards: [], cegs: [] };
  }

  function newStages() {
    const s = {};
    STAGES.forEach((d) => (s[d.key] = { done: false, value: null, date: '', code: '' }));
    return s;
  }

  function log(c, text, at) {
    c.history.push({ id: uid(), at: at || Date.now(), text });
  }

  /* ---------- Dados de exemplo (sempre marcados como exemplo) ---------- */
  function seed() {
    const now = Date.now();
    const a = { id: uid(), name: 'Idol Exemplo A', sample: true };
    const b = { id: uid(), name: 'Idol Exemplo B', sample: true };
    state.idols.push(a, b);

    let n = 0;
    const mk = (idol, name, ref, cat, prio, acq) => {
      const i = n++;
      state.cards.push({
        id: uid(), idolId: idol.id, image: sampleCardImage(i), name, reference: ref,
        category: cat, priority: prio, acquired: !!acq,
        acquiredAt: acq ? now - i * 86400000 : null, createdAt: now + i, sample: true
      });
    };
    mk(a, 'Exemplo 1', 'Álbum Exemplo 1', 'Álbuns', 'alta', true);
    mk(a, 'Exemplo 2', 'Álbum Exemplo 1', 'Álbuns', 'media', false);
    mk(a, 'Exemplo 3', 'Álbum Exemplo 1', 'Álbuns', 'baixa', false);
    mk(a, 'Exemplo 4', 'Era Exemplo', 'Eras', 'media', true);
    mk(a, 'Exemplo 5', 'Era Exemplo', 'Eras', 'alta', false);
    mk(a, 'Exemplo 6', 'POB Exemplo', 'POBs', 'alta', false);
    mk(a, 'Exemplo 7', 'Evento Exemplo', 'Lucky Draws', 'media', false);
    mk(a, 'Exemplo 8', 'Evento Exemplo', 'Fansigns', 'baixa', false);
    mk(a, 'Exemplo 9', 'Coleção Exemplo', 'Coleções', 'media', false);
    mk(b, 'Exemplo 10', 'Álbum Exemplo 2', 'Álbuns', 'alta', false);
    mk(b, 'Exemplo 11', 'Álbum Exemplo 2', 'Álbuns', 'media', true);
    mk(b, 'Exemplo 12', 'POB Exemplo', 'POBs', 'baixa', false);

    /* Compra parcelada, em andamento */
    const c1 = {
      id: uid(), name: 'CEG Exemplo — álbum', store: 'Loja exemplo', product: 'Álbum exemplo (versão A)',
      value: 189.9, mode: 'parcelado',
      installments: { total: 3, payments: [{ id: uid(), date: isoDaysAgo(20), amount: 63.3 }] },
      stages: newStages(), history: [], createdAt: now - 25 * 86400000, updatedAt: now - 20 * 86400000, sample: true
    };
    log(c1, 'Compra registrada', c1.createdAt);
    log(c1, 'Parcela paga registrada (' + fmtMoney(63.3) + ' em ' + fmtDate(isoDaysAgo(20)) + ')', c1.updatedAt);

    /* Compra à vista, com etapas já avançadas */
    const c2 = {
      id: uid(), name: 'CEG Exemplo — POB', store: 'Organizadora exemplo', product: 'POB exemplo',
      value: 95, mode: 'avista', installments: { total: null, payments: [] },
      stages: newStages(), history: [], createdAt: now - 40 * 86400000, updatedAt: now - 6 * 86400000, sample: true
    };
    c2.stages.payment = { done: true, value: null, date: isoDaysAgo(38), code: '' };
    c2.stages.intl = { done: true, value: 40, date: isoDaysAgo(6), code: '' };
    log(c2, 'Compra registrada', c2.createdAt);
    log(c2, 'Pagamento da compra: marcada como concluída', now - 38 * 86400000);
    log(c2, 'Frete internacional: valor informado (' + fmtMoney(40) + ')', now - 8 * 86400000);
    log(c2, 'Frete internacional: marcada como concluída', c2.updatedAt);
    state.cegs.push(c1, c2);
  }

  async function load() {
    remote = PDC.api && PDC.api.mode === 'remote';
    if (remote) {
      const server = await PDC.api.getState();
      if (server.rev === 0 && !(server.meta && server.meta.seeded)) {
        /* Conta nova: oferece trazer o que já estava salvo neste navegador; senão, começa com os exemplos. */
        state = blank();
        const local = await readPersisted();
        const real = local && [].concat(local.idols || [], local.cards || [], local.cegs || []).some((x) => !x.sample);
        const useLocal = real && await PDC.ui.confirm({
          title: 'Trazer seus dados deste navegador?',
          message: 'Encontramos photocards e compras salvos só neste navegador. Quer copiá-los para a sua conta, para acessar em qualquer dispositivo?',
          confirmLabel: 'Copiar para a conta'
        });
        if (useLocal) {
          state = Object.assign(blank(), local);
          state.meta = Object.assign({}, state.meta, { seeded: true });
          await clearLocal();
        } else {
          seed();
          state.meta.seeded = true;
        }
        rev = server.rev;
        snap = { idols: new Map(), cards: new Map(), cegs: new Map() };
        snapMeta = '{}';
        await syncRemote();
      } else {
        adopt(server);
      }
      return;
    }

    const saved = await readPersisted();
    state = saved && typeof saved === 'object' ? saved : blank();
    state.meta = state.meta || { seeded: false };
    state.idols = state.idols || [];
    state.cards = state.cards || [];
    state.cegs = state.cegs || [];
    if (!state.meta.seeded) {
      seed();
      state.meta.seeded = true;
      scheduleSave();
    }
  }

  /* ---------- Consultas ---------- */
  const idol = (id) => state.idols.find((i) => i.id === id);
  const cardsOf = (idolId) => state.cards.filter((c) => c.idolId === idolId);
  const ceg = (id) => state.cegs.find((c) => c.id === id);
  const nextPending = (c) => STAGES.find((s) => !c.stages[s.key].done) || null;
  const doneCount = (c) => STAGES.filter((s) => c.stages[s.key].done).length;
  const hasSamples = () => state.idols.some((i) => i.sample) || state.cards.some((c) => c.sample) || state.cegs.some((c) => c.sample);

  /* ---------- Wishlist ---------- */
  function addIdol(name) {
    const i = { id: uid(), name: name };
    state.idols.push(i);
    commit();
    return i.id;
  }
  function renameIdol(id, name) {
    const i = idol(id);
    if (i) { i.name = name; commit(); }
  }
  function removeIdol(id) {
    state.cards = state.cards.filter((c) => c.idolId !== id);
    state.idols = state.idols.filter((i) => i.id !== id);
    commit();
  }

  function saveCard(d) {
    if (d.id) {
      const c = state.cards.find((x) => x.id === d.id);
      if (!c) return;
      const becameAcquired = d.acquired && !c.acquired;
      Object.assign(c, { image: d.image, name: d.name, reference: d.reference, category: d.category, priority: d.priority, acquired: d.acquired, holder: d.holder || null });
      if (becameAcquired) c.acquiredAt = Date.now();
      if (!d.acquired) c.acquiredAt = null;
    } else {
      state.cards.push({
        id: uid(), idolId: d.idolId, image: d.image, name: d.name, reference: d.reference,
        category: d.category, priority: d.priority, acquired: d.acquired, holder: d.holder || null,
        acquiredAt: d.acquired ? Date.now() : null, createdAt: Date.now()
      });
    }
    commit();
  }
  function toggleAcquired(id) {
    const c = state.cards.find((x) => x.id === id);
    if (!c) return false;
    c.acquired = !c.acquired;
    c.acquiredAt = c.acquired ? Date.now() : null;
    commit();
    return c.acquired;
  }
  function removeCard(id) {
    state.cards = state.cards.filter((c) => c.id !== id);
    commit();
  }

  /* ---------- Categorias da wishlist (editáveis pela pessoa; ficam em meta e sincronizam com a conta) ---------- */
  const categories = () => (state && Array.isArray(state.meta.categories) ? state.meta.categories : DEFAULT_CATEGORIES);

  /* Devolve null se deu certo, ou o texto do problema. */
  function addCategory(name) {
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!name) return 'Escreva o nome da categoria.';
    if (name.length > 40) return 'Use até 40 caracteres.';
    const list = categories();
    if (list.some((c) => c.toLowerCase() === name.toLowerCase())) return 'Essa categoria já existe.';
    state.meta.categories = list.concat(name);
    commit();
    return null;
  }

  /* Os photocards da categoria excluída continuam na wishlist, sem categoria. */
  function removeCategory(name) {
    state.meta.categories = categories().filter((c) => c !== name);
    state.cards.forEach((c) => { if (c.category === name) c.category = ''; });
    commit();
  }
  const cardsInCategory = (name) => (state ? state.cards.filter((c) => c.category === name).length : 0);

  /* ---------- Minhas CEGs ---------- */
  function saveCeg(d) {
    const now = Date.now();
    if (d.id) {
      const c = ceg(d.id);
      if (!c) return null;
      const changed = [];
      if (c.name !== d.name) { changed.push('nome'); c.name = d.name; }
      if (c.store !== d.store) { changed.push('loja'); c.store = d.store; }
      if (c.product !== d.product) { changed.push('produto'); c.product = d.product; }
      if (changed.length) log(c, 'Dados atualizados (' + changed.join(', ') + ')');
      if (c.value !== d.value) {
        log(c, d.value === null ? 'Valor da compra removido'
          : c.value === null ? 'Valor da compra informado (' + fmtMoney(d.value) + ')'
          : 'Valor da compra alterado de ' + fmtMoney(c.value) + ' para ' + fmtMoney(d.value));
        c.value = d.value;
      }
      if (c.mode !== d.mode) {
        log(c, 'Modalidade de pagamento: ' + (d.mode === 'parcelado' ? 'parcelado' : 'à vista'));
        c.mode = d.mode;
      }
      if (d.mode === 'parcelado' && c.installments.total !== d.total) {
        log(c, d.total ? 'Número de parcelas: ' + d.total : 'Número de parcelas removido');
        c.installments.total = d.total;
      }
      c.updatedAt = now;
      commit();
      return c.id;
    }
    const c = {
      id: uid(), name: d.name, store: d.store, product: d.product, value: d.value, mode: d.mode,
      installments: { total: d.mode === 'parcelado' ? d.total : null, payments: [] },
      stages: newStages(), history: [], createdAt: now, updatedAt: now
    };
    log(c, 'Compra registrada', now);
    state.cegs.push(c);
    commit();
    return c.id;
  }

  function removeCeg(id) {
    state.cegs = state.cegs.filter((c) => c.id !== id);
    commit();
  }

  function updateStage(id, key, patch) {
    const c = ceg(id);
    if (!c) return;
    const def = STAGES.find((s) => s.key === key);
    const s = c.stages[key];
    const L = def.label;
    const lines = [];

    if (patch.done !== undefined && patch.done !== s.done) {
      s.done = patch.done;
      lines.push(L + ': ' + (s.done ? 'marcada como concluída' : 'voltou para pendente'));
    }
    if (def.cost && 'value' in patch) {
      const oldV = key === 'payment' ? c.value : s.value;
      const newV = patch.value;
      if (oldV !== newV) {
        if (key === 'payment') c.value = newV; else s.value = newV;
        lines.push(newV === null ? L + ': valor removido'
          : oldV === null ? L + ': valor informado (' + fmtMoney(newV) + ')'
          : L + ': valor alterado de ' + fmtMoney(oldV) + ' para ' + fmtMoney(newV));
      }
    }
    if (def.dateLabel && 'date' in patch && patch.date !== s.date) {
      s.date = patch.date;
      lines.push(patch.date ? L + ': ' + def.dateLabel.toLowerCase() + ' em ' + fmtDate(patch.date) : L + ': data removida');
    }
    if (def.code && 'code' in patch && patch.code !== s.code) {
      const had = !!s.code;
      s.code = patch.code;
      lines.push(patch.code ? L + ': código ' + patch.code + (had ? ' (alterado)' : ' registrado') : L + ': código removido');
    }
    if (key === 'payment' && c.mode === 'parcelado' && 'total' in patch && patch.total !== c.installments.total) {
      c.installments.total = patch.total;
      lines.push(patch.total ? L + ': número de parcelas ' + patch.total : L + ': número de parcelas removido');
    }
    if (lines.length) {
      lines.forEach((t) => log(c, t));
      c.updatedAt = Date.now();
      commit();
    }
  }

  function addPayment(id, p) {
    const c = ceg(id);
    if (!c) return;
    c.installments.payments.push({ id: uid(), date: p.date, amount: p.amount });
    log(c, 'Parcela paga registrada (' + (p.amount === null ? 'valor não informado' : fmtMoney(p.amount)) + ' em ' + fmtDate(p.date) + ')');
    c.updatedAt = Date.now();
    commit();
  }
  function removePayment(id, pid) {
    const c = ceg(id);
    if (!c) return;
    const p = c.installments.payments.find((x) => x.id === pid);
    if (!p) return;
    c.installments.payments = c.installments.payments.filter((x) => x.id !== pid);
    log(c, 'Registro de parcela removido (' + fmtDate(p.date) + ')');
    c.updatedAt = Date.now();
    commit();
  }

  function removeSamples() {
    state.cards = state.cards.filter((c) => !c.sample);
    state.cegs = state.cegs.filter((c) => !c.sample);
    state.idols = state.idols.filter((i) => !i.sample || state.cards.some((c) => c.idolId === i.id));
    state.idols.forEach((i) => delete i.sample);
    commit();
  }

  PDC.Store = {
    DEFAULT_CATEGORIES, categories, addCategory, removeCategory, cardsInCategory, PRIORITIES, STAGES, HOLDERS, HOLDER_SETS,
    load, refresh, flushNow, on: (fn) => listeners.add(fn), state: () => state,
    idol, cardsOf, ceg, nextPending, doneCount, hasSamples,
    addIdol, renameIdol, removeIdol, saveCard, toggleAcquired, removeCard,
    saveCeg, removeCeg, updateStage, addPayment, removePayment, removeSamples
  };
})();
