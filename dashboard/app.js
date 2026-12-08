// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/
// by main.ts) and renders the ranked board, filters, a per-protocol detail
// view with the model's own inputs and the farm plan board.json carries, and
// a separate Live token view. No network: every byte it shows is in data.js.
// State lives in the URL hash, so a view can be opened straight from a link.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  app.setAttribute('aria-busy', 'false');

  var state = { q: '', category: 'all', chain: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null };
  var scrolledToDetail = false;

  function parseHash() {
    var h = window.location.hash.replace(/^#/, '');
    var out = {};
    h.split('&').forEach(function (part) {
      var kv = part.split('=');
      if (kv[0]) out[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
    });
    return out;
  }
  function applyHash() {
    var h = parseHash();
    if (h.tab) state.tab = h.tab === 'live' ? 'live' : 'pre-token';
    if (h.q !== undefined) state.q = h.q;
    if (h.category) state.category = h.category;
    if (h.chain) state.chain = h.chain;
    if (h.sort) state.sort = h.sort;
    if (h.detail) state.selected = h.detail;
  }
  function writeHash() {
    var parts = [];
    parts.push('tab=' + state.tab);
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    if (state.category !== 'all') parts.push('category=' + encodeURIComponent(state.category));
    if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
    if (state.sort !== 'implied') parts.push('sort=' + state.sort);
    if (state.selected) parts.push('detail=' + encodeURIComponent(state.selected));
    history.replaceState(null, '', '#' + parts.join('&'));
  }

  var usdFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usdFmt.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // The model in one function: the page recomputes a row from the snapshot
  // figures and checks the number board.json carries, so the page's code and
  // the board's data are visibly the same arithmetic.
  function impliedOf(row, model) {
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * model.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? model.unknown_age_days : row.age_days;
    var maturity = model.maturity_floor + (Math.min(Math.max(age, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * growthMult * maturity));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { seen[r.category || 'Uncategorized'] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { (r.chains || []).forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  // Median category multiple among the board's own rows, for the model card.
  function topMultiples() {
    var byCat = {};
    DATA.rows.forEach(function (r) {
      var k = r.category || 'Uncategorized';
      (byCat[k] = byCat[k] || []).push(r.category_multiple);
    });
    return Object.keys(byCat)
      .map(function (k) {
        var v = byCat[k].slice().sort(function (a, b) { return a - b; });
        var mid = Math.floor(v.length / 2);
        var med = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
        return { cat: k, n: v.length, med: med };
      })
      .sort(function (a, b) { return b.n - a.n; })
      .slice(0, 8);
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    var dir = state.dir;
    rows.sort(function (a, b) {
      var av, bv;
      if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -9999 : a.change_7d; bv = b.change_7d === null ? -9999 : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? -1 : a.age_days; bv = b.age_days === null ? -1 : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      return (bv - av) * dir * -1 * -1 || (a.rank - b.rank);
    });
    if (state.sort === 'implied' && state.dir === -1) rows.sort(function (a, b) { return a.rank - b.rank; });
    return rows;
  }

  function renderDetail(row) {
    var model = DATA.model;
    var recomputed = impliedOf(row, model);
    var match = recomputed === row.implied_value_usd;
    var growth = Math.min(model.growth_cap, Math.max(model.growth_floor, row.change_7d === null ? 0 : row.change_7d));
    var multNote = row.multiple_source.indexOf('listed peers') >= 0
      ? 'category median, ' + row.multiple_source
      : 'global median';
    var math = fmtUsd(row.tvl_usd) + ' TVL x ' + row.category_multiple.toFixed(2) + 'x multiple (' + multNote + ')' +
      ' x ' + (1 + (growth / 100) * model.growth_weight).toFixed(2) + ' growth x ' + row.maturity_multiplier.toFixed(2) + ' maturity = ' + fmtUsd(row.implied_value_usd);
    var box = el('section', { class: 'detail', id: 'detail' },
      el('h2', { text: '#' + row.rank + ' ' + row.name }),
      el('p', { class: 'meta', text: (row.category || 'Uncategorized') + '  ·  ' + (row.chains || []).join(', ') + '  ·  listed ' + (row.listed_at || 'unknown') + '  ·  no token on record' }),
      el('div', { class: 'grid' },
        el('div', { class: 'cell' }, el('div', { class: 'k', text: 'Implied value' }), el('div', { class: 'v', text: fmtUsd(row.implied_value_usd) }), el('div', { class: 's', text: 'if it launched at this size' })),
        el('div', { class: 'cell' }, el('div', { class: 'k', text: 'TVL' }), el('div', { class: 'v', text: fmtUsd(row.tvl_usd) }), el('div', { class: 's', text: fmtPct(row.change_7d) + ' over 7 days' })),
        el('div', { class: 'cell' }, el('div', { class: 'k', text: 'Category multiple' }), el('div', { class: 'v', text: row.category_multiple.toFixed(2) + 'x' }), el('div', { class: 's', text: row.multiple_source })),
        el('div', { class: 'cell' }, el('div', { class: 'k', text: 'Age, no token' }), el('div', { class: 'v', text: fmtAge(row.age_days) }), el('div', { class: 's', text: 'maturity x' + row.maturity_multiplier.toFixed(2) }))
      ),
      el('div', { class: 'math', text: math }),
      el('p', { class: 'note', text: match ? 'This page recomputes the row from the snapshot figures and matches board.json exactly.' : 'Page recomputation: ' + fmtUsd(recomputed) + ' (board.json carries ' + fmtUsd(row.implied_value_usd) + ').' }),
      el('h3', { text: 'How to farm it' }),
      el('ol', { class: 'plan' }, row.farm_steps.map(function (s) {
        var m = s.match(/^(.*?) Cost: (.*?)\. Time: (.*?)\.?$/);
        if (!m) return el('li', { text: s });
        return el('li', {}, el('span', { text: m[1] + ' ' }), el('span', { class: 'cost', text: 'Cost: ' + m[2] + '.' }), el('span', { text: ' ' }), el('span', { class: 'time', text: 'Time: ' + m[3] + '.' }));
      })),
      el('p', { class: 'note', text: 'Implied value is this radar\u2019s own claim from the snapshot\u2019s figures, never a promise that a token is issued or what it will be worth.' })
    );
    return box;
  }

  function render() {
    writeHash();
    app.innerHTML = '';
    var wrap = el('div', { class: 'wrap' });

    var hero = el('header', { class: 'hero' },
      el('div', { class: 'eyebrow', text: 'Token launch radar  ·  snapshot ' + DATA.as_of }),
      el('h1', { html: 'TOKEN RADAR<span class="dot">.</span>' }),
      el('p', { class: 'sub', text: 'Protocols with no token yet, ranked by what their token would be worth if the protocol launched at its current size. Every value follows from the snapshot\u2019s own figures: TVL, seven-day growth, and how long the protocol has run with no token.' }),
      el('div', { class: 'stats' },
        el('span', { class: 'chip', html: '<b>' + DATA.board_size + '</b> ranked' }),
        el('span', { class: 'chip', html: '<b>' + DATA.watchlist_size + '</b> on the watchlist' }),
        el('span', { class: 'chip', html: '<b>' + DATA.early_size + '</b> early, below the floor' }),
        el('span', { class: 'chip', html: '<b>' + DATA.live_size + '</b> live tokens set aside' }),
        el('span', { class: 'chip amber', html: 'model <b>' + esc(DATA.model_version) + '</b>' })
      )
    );
    wrap.appendChild(hero);

    var mults = topMultiples();
    var modelCard = el('section', { class: 'model' },
      el('h2', { text: 'How a row is priced' }),
      el('p', { text: 'The market sets the price: each category\u2019s multiple is the median market-cap / TVL of the token-bearing protocols in that category (at least 3 peers, else the global median of ' + DATA.global_multiple.toFixed(2) + 'x), clamped to 0.02x\u20132.00x. Growth and age then tilt it. No name is ever special-cased.' }),
      el('div', { class: 'formula', text: 'implied = TVL x category multiple x (1 + 0.40 x growth 7d, clamped -50%..+100%) x (0.85 + 0.15 x age / 1095d)' }),
      el('div', { class: 'multiples' }, mults.map(function (m) {
        return el('span', { class: 'mult', html: '<b>' + esc(m.cat) + '</b> ' + m.med.toFixed(2) + 'x · ' + m.n + ' rows' });
      }))
    );
    wrap.appendChild(modelCard);

    var tabs = el('div', { class: 'tabs' },
      el('button', { class: 'tab' + (state.tab === 'pre-token' ? ' active' : ''), text: 'Pre-token board (' + DATA.board_size + ')', onclick: function () { state.tab = 'pre-token'; state.selected = null; render(); } }),
      el('button', { class: 'tab' + (state.tab === 'live' ? ' active' : ''), text: 'Live tokens (' + DATA.live_size + ')', onclick: function () { state.tab = 'live'; state.selected = null; render(); } })
    );
    wrap.appendChild(tabs);

    if (state.tab === 'live') {
      var liveTable = el('table', { class: 'board' },
        el('thead', {}, el('tr', {},
          el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'Chains' }),
          el('th', { class: 'num', text: 'TVL' }), el('th', { class: 'num', text: 'Market cap' }),
          el('th', { class: 'num', text: 'Mcap / TVL' }), el('th', { class: 'num', text: '7d' }))),
        el('tbody', {}, DATA.live.map(function (p) {
          var ratio = (p.mcap_usd && p.tvl_usd) ? (p.mcap_usd / p.tvl_usd).toFixed(2) + 'x' : 'n/a';
          return el('tr', {},
            el('td', {}, el('span', { class: 'name', text: p.name }), el('br'), el('span', { class: 'slug', text: p.slug })),
            el('td', {}, el('span', { class: 'tag', text: p.category || 'Uncategorized' })),
            el('td', { text: (p.chains || []).slice(0, 3).join(', ') }),
            el('td', { class: 'num', text: fmtUsd(p.tvl_usd) }),
            el('td', { class: 'num', text: fmtUsd(p.mcap_usd) }),
            el('td', { class: 'num', text: ratio }),
            el('td', { class: 'num ' + (p.change_7d === null ? '' : p.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(p.change_7d) }));
        }))
      );
      wrap.appendChild(el('p', { class: 'count', text: 'These already trade, so the board shows the market\u2019s own value for them instead of a model\u2019s. They are the peers the pre-token multiples are calibrated from.' }));
      wrap.appendChild(liveTable);
    } else {
      var controls = el('div', { class: 'controls' },
        el('input', { type: 'search', placeholder: 'Search name or slug\u2026', value: state.q, oninput: function (e) { state.q = e.target.value; render(); } }),
        el('select', { onchange: function (e) { state.category = e.target.value; render(); } },
          el('option', { value: 'all', text: 'All categories' }),
          categories().map(function (c) { return el('option', { value: c, text: c, selected: state.category === c ? 'selected' : null }); })),
        el('select', { onchange: function (e) { state.chain = e.target.value; render(); } },
          el('option', { value: 'all', text: 'All chains' }),
          chains().map(function (c) { return el('option', { value: c, text: c, selected: state.chain === c ? 'selected' : null }); })),
        el('select', { onchange: function (e) { state.sort = e.target.value; render(); } },
          el('option', { value: 'implied', text: 'Sort: implied value', selected: state.sort === 'implied' ? 'selected' : null }),
          el('option', { value: 'tvl', text: 'Sort: TVL', selected: state.sort === 'tvl' ? 'selected' : null }),
          el('option', { value: 'growth', text: 'Sort: 7-day growth', selected: state.sort === 'growth' ? 'selected' : null }),
          el('option', { value: 'age', text: 'Sort: age', selected: state.sort === 'age' ? 'selected' : null }))
      );
      wrap.appendChild(controls);

      var rows = filteredRows();
      wrap.appendChild(el('p', { class: 'count', text: 'Showing ' + rows.length + ' of ' + DATA.board_size + ' ranked protocols. Click a row for its model breakdown and farm plan.' }));

      var maxImplied = DATA.rows.length ? DATA.rows[0].implied_value_usd : 1;
      var head = el('thead', {}, el('tr', {},
        el('th', { text: '#', onclick: function () { state.sort = 'implied'; render(); } }),
        el('th', { text: 'Protocol' }),
        el('th', { text: 'Category' }),
        el('th', { text: 'Chains' }),
        el('th', { class: 'num', text: 'TVL', onclick: function () { state.sort = 'tvl'; render(); } }),
        el('th', { class: 'num', text: '7d', onclick: function () { state.sort = 'growth'; render(); } }),
        el('th', { class: 'num', text: 'Age', onclick: function () { state.sort = 'age'; render(); } }),
        el('th', { class: 'num', text: 'Implied value' })));
      var body = el('tbody', {}, rows.slice(0, 100).map(function (r) {
        var pct = Math.max(2, Math.round((r.implied_value_usd / maxImplied) * 100));
        return el('tr', { class: state.selected === r.slug ? 'sel' : null, onclick: function () { state.selected = r.slug; render(); document.getElementById('detail').scrollIntoView({ block: 'start' }); } },
          el('td', {}, el('span', { class: 'rank' + (r.rank <= 3 ? ' top' : ''), text: String(r.rank) })),
          el('td', {}, el('span', { class: 'name', text: r.name }), el('br'), el('span', { class: 'slug', text: r.slug })),
          el('td', {}, el('span', { class: 'tag', text: r.category || 'Uncategorized' })),
          el('td', { text: (r.chains || []).slice(0, 3).join(', ') }),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          el('td', { class: 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) }),
          el('td', { class: 'num', text: fmtAge(r.age_days) }),
          el('td', { class: 'num' },
            el('span', { class: 'val', text: fmtUsd(r.implied_value_usd) }),
            el('div', { class: 'bar' }, el('i', { style: 'width:' + pct + '%' })),
            el('div', { class: 'slug', text: r.category_multiple.toFixed(2) + 'x multiple' })));
      }));
      var table = el('table', { class: 'board' }, head, body);
      wrap.appendChild(table);
      if (rows.length > 100) wrap.appendChild(el('p', { class: 'count', text: 'First 100 rows shown. Narrow the search or a filter to see the rest.' }));
      if (rows.length === 0) wrap.appendChild(el('div', { class: 'empty', text: 'No protocol matches these filters.' }));

      var sel = null;
      if (state.selected) {
        for (var i = 0; i < DATA.rows.length; i++) if (DATA.rows[i].slug === state.selected) { sel = DATA.rows[i]; break; }
      }
      if (sel) {
        wrap.appendChild(renderDetail(sel));
        if (!scrolledToDetail) {
          scrolledToDetail = true;
          var detailEl = document.getElementById('detail');
          if (detailEl) detailEl.scrollIntoView({ block: 'start' });
        }
      }
    }

    wrap.appendChild(el('footer', { text: 'Data: snapshot of 758 protocols from DefiLlama, fetched 2026-11-14. Watchlist floor $50,000,000 TVL. Implied values are this radar\u2019s own claim from the snapshot\u2019s figures, never a promise that a token is issued or what it will be worth.' }));
    app.appendChild(wrap);
  }

  applyHash();
  window.addEventListener('hashchange', function () { applyHash(); render(); });
  render();
})();
