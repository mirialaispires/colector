/* util.js — helpers de DOM, ícones, formatação */
(function () {
  'use strict';
  const PDC = (window.PDC = window.PDC || {});

  /* ---------- DOM ---------- */
  function append(el, kids) {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      el.append(k.nodeType ? k : document.createTextNode(String(k)));
    }
  }

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    append(el, kids);
    return el;
  }

  /* ---------- Ícones (traço único, 24x24) ---------- */
  const ICONS = {
    home: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    file: '<path d="M6 3h8l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v4h4M8.5 12h7M8.5 16h5"/>',
    star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9 6.8 19.7l1-5.9L3.5 9.7l5.9-.8z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/>',
    edit: '<path d="M4 20h4l10-10-4-4L4 16z"/><path d="M13 7l4 4"/>',
    trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 4 3.5 3-2.5 4 3.5"/>',
    chevron: '<path d="M9 6l6 6-6 6"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'
  };

  /* ---------- Imagens (PNGs em assets/img) ---------- */
  const IMG = 'assets/img/';
  function img(file, box, extra) {
    const s = document.createElement('span');
    s.className = 'ico ico--img' + (extra ? ' ' + extra : '');
    s.setAttribute('aria-hidden', 'true');
    s.style.width = s.style.height = box + 'px';
    const i = document.createElement('img');
    i.src = IMG + file; i.alt = ''; i.draggable = false; i.decoding = 'async';
    s.append(i);
    return s;
  }

  /* Ícones que usam PNG: nome -> [arquivo, fator de tamanho] */
  const IMG_ICONS = {
    trash: ['icone-lixeira.png', 1.3],
    file: ['icone-caixa-ceg.png', 1.2],
    folder: ['pasta-rosa.png', 1.2],
    home: ['px/inicio.png', 1.2]
  };

  /* Glifos pixel art (grade 16x16, monocromáticos): SVG inline que herda a cor do texto */
  const PX_PATHS = {"plus": "M7 3h2v1h-2zM7 4h2v1h-2zM7 5h2v1h-2zM7 6h2v1h-2zM3 7h10v1h-10zM3 8h10v1h-10zM7 9h2v1h-2zM7 10h2v1h-2zM7 11h2v1h-2zM7 12h2v1h-2z", "close": "M3 3h2v1h-2zM11 3h2v1h-2zM4 4h2v1h-2zM10 4h2v1h-2zM5 5h2v1h-2zM9 5h2v1h-2zM6 6h4v1h-4zM7 7h2v1h-2zM6 8h4v1h-4zM5 9h2v1h-2zM9 9h2v1h-2zM4 10h2v1h-2zM10 10h2v1h-2zM3 11h2v1h-2zM11 11h2v1h-2zM3 12h1v1h-1zM12 12h1v1h-1z", "check": "M12 4h2v1h-2zM11 5h3v1h-3zM10 6h3v1h-3zM9 7h3v1h-3zM2 8h2v1h-2zM8 8h3v1h-3zM2 9h3v1h-3zM7 9h3v1h-3zM3 10h6v1h-6zM4 11h4v1h-4zM5 12h2v1h-2z", "download": "M7 2h2v1h-2zM7 3h2v1h-2zM7 4h2v1h-2zM7 5h2v1h-2zM7 6h2v1h-2zM4 7h8v1h-8zM5 8h6v1h-6zM6 9h4v1h-4zM7 10h2v1h-2zM2 12h2v1h-2zM12 12h2v1h-2zM2 13h12v1h-12zM2 14h12v1h-12z", "edit": "M12 1h2v1h-2zM11 2h4v1h-4zM10 3h5v1h-5zM9 4h5v1h-5zM8 5h5v1h-5zM7 6h5v1h-5zM6 7h5v1h-5zM5 8h5v1h-5zM4 9h5v1h-5zM3 10h5v1h-5zM2 11h5v1h-5zM2 12h4v1h-4zM2 13h2v1h-2z", "image": "M2 3h12v1h-12zM2 4h1v1h-1zM13 4h1v1h-1zM2 5h1v1h-1zM4 5h2v1h-2zM13 5h1v1h-1zM2 6h1v1h-1zM4 6h2v1h-2zM13 6h1v1h-1zM2 7h1v1h-1zM13 7h1v1h-1zM2 8h1v1h-1zM6 8h1v1h-1zM10 8h1v1h-1zM13 8h1v1h-1zM2 9h1v1h-1zM5 9h3v1h-3zM9 9h1v1h-1zM11 9h1v1h-1zM13 9h1v1h-1zM2 10h1v1h-1zM4 10h1v1h-1zM8 10h2v1h-2zM12 10h2v1h-2zM2 11h2v1h-2zM13 11h1v1h-1zM2 12h12v1h-12z"};
  const PX_ICONS = Object.keys(PX_PATHS);
  function pxIcon(name, size) {
    const s = document.createElement('span');
    s.className = 'ico ico--px';
    s.setAttribute('aria-hidden', 'true');
    const px = size >= 24 ? 32 : 16;
    s.innerHTML = '<svg viewBox="0 0 16 16" width="' + px + '" height="' + px + '" fill="currentColor" shape-rendering="crispEdges"><path d="' + PX_PATHS[name] + '"/></svg>';
    return s;
  }

  function icon(name, size) {
    size = size || 18;
    if (PX_ICONS.includes(name)) return pxIcon(name, size);
    if (IMG_ICONS[name]) return img(IMG_ICONS[name][0], Math.round(size * IMG_ICONS[name][1]));
    const s = document.createElement('span');
    s.className = 'ico';
    s.setAttribute('aria-hidden', 'true');
    s.innerHTML = '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
    return s;
  }

  /* Pastas: 'closed' e 'pink' se alternam entre os idols; 'open' marca a pasta atual e "todas as pastas". */
  const FOLDERS = { closed: 'pasta-fechada.png', pink: 'pasta-rosa.png', open: 'pasta-aberta.png' };
  const folderVariant = (i) => (i % 2 === 0 ? 'closed' : 'pink');
  function folderIcon(variant, size) {
    return img(FOLDERS[variant] || FOLDERS.closed, size || 48);
  }

  /* Logo: gatinho (PNG enviado) ao lado do nome "colector" */
  function logo(height) {
    height = height || 30;
    const s = img('logo-gato.png', height, 'ico--logo');
    s.style.width = 'auto';
    s.style.aspectRatio = '406 / 480';
    return s;
  }

  /* ---------- Formatação ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  function fmtMoney(v) {
    return v === null || v === undefined || v === '' ? '—' : brl.format(v);
  }

  /* Texto -> número. Vazio = null. Inválido = NaN. */
  function parseMoney(str) {
    let s = String(str === null || str === undefined ? '' : str).replace(/R\$/gi, '').replace(/\s/g, '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  }

  function moneyToInput(v) {
    return v === null || v === undefined ? '' : String(v).replace('.', ',');
  }

  function fmtDate(x) {
    if (!x) return '';
    if (typeof x === 'number') {
      const d = new Date(x);
      return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(x);
    return m ? m[3] + '/' + m[2] + '/' + m[1] : String(x);
  }

  function fmtDateTime(ms) {
    const d = new Date(ms);
    return fmtDate(ms) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function isoOf(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  const todayISO = () => isoOf(new Date());
  function isoDaysAgo(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return isoOf(d);
  }

  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

  /* Imagem de exemplo (claramente identificada como EXEMPLO) */
  function sampleCardImage(i) {
    const colors = ['#DCD7F2', '#F1DCE2', '#F3E8B9', '#DCEADF'];
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 550 860">' +
      '<rect width="550" height="860" fill="' + colors[i % 4] + '"/>' +
      '<rect x="24" y="24" width="502" height="812" fill="none" stroke="#30313A" stroke-opacity=".35" stroke-width="3"/>' +
      '<text x="275" y="420" text-anchor="middle" font-family="monospace" font-size="46" fill="#30313A" fill-opacity=".65">EXEMPLO</text>' +
      '<text x="275" y="480" text-anchor="middle" font-family="monospace" font-size="32" fill="#30313A" fill-opacity=".5">#' + (i + 1) + '</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  PDC.util = { h, icon, folderIcon, folderVariant, logo, img, fmtMoney, parseMoney, moneyToInput, fmtDate, fmtDateTime, todayISO, isoDaysAgo, uid, sampleCardImage };
})();
