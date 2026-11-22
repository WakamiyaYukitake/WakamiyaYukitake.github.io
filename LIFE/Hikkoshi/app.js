/* Hikkoshi — 熊本→東京の引っ越し ＆ 東京の持ち物管理
 *
 * 画面：入力 / リスト / 出力
 * 1つのアイテムは「どうする？（plan）」と「いまの状態（status）」を持ち、
 * 状態はplanごとの流れに沿って進む。引っ越し後はそのまま東京の持ち物台帳になる。
 */
(function () {
  'use strict';

  // ---------- 定義 ----------
  var CATEGORIES = ['家具', '家電', '洋服', '食器・キッチン', '日用品', '寝具', '本・書類', '趣味', 'その他'];
  var PLANS = [
    { id: 'ship', label: '東京へ送る' },
    { id: 'carry', label: '手持ちで運ぶ' },
    { id: 'buy', label: '東京で買う' },
    { id: 'owned', label: '東京にある' },
    { id: 'sell', label: '売る' },
    { id: 'discard', label: '処分' },
    { id: 'pending', label: '未定' }
  ];
  var STATUSES = {
    ship: [['kumamoto', '熊本にある'], ['packed', '箱詰め済み'], ['shipped', '発送済み'], ['arrived', '東京に届いた']],
    carry: [['kumamoto', '熊本にある'], ['packed', '荷造り済み'], ['arrived', '東京に届いた']],
    buy: [['planned', '検討中'], ['decided', '買う物決定'], ['purchased', '購入済み'], ['arrived', '東京にある']],
    sell: [['todo', '未対応'], ['listed', '出品中'], ['done', '売却済み']],
    discard: [['todo', '未対応'], ['done', '処分済み']]
  };
  var GROUPS = [
    { id: 'all', label: 'すべて', test: function () { return true; } },
    { id: 'move', label: '持っていく', test: function (it) { return it.plan === 'ship' || it.plan === 'carry'; } },
    { id: 'buy', label: '買う', test: function (it) { return it.plan === 'buy'; } },
    { id: 'tokyo', label: '東京にある', test: function (it) { return it.plan === 'owned' || it.status === 'arrived'; } },
    { id: 'out', label: '売る・処分・未定', test: function (it) { return it.plan === 'sell' || it.plan === 'discard' || it.plan === 'pending' || !it.plan; } }
  ];
  var FORMATS = [
    { id: 'photo', ic: '🖼', label: '写真付き一覧', desc: 'カテゴリ別に写真・サイズ・場所・メモを並べた一覧' },
    { id: 'movers', ic: '🚚', label: '家財リスト（引越し業者向け）', desc: '送る／手持ちの物だけ。品名・個数・サイズ・重さ・段ボールの表' },
    { id: 'labels', ic: '📦', label: '段ボールラベル', desc: '箱ごとに大きな記号と中身の一覧。箱に貼る用' },
    { id: 'shopping', ic: '🛒', label: '買い物リスト', desc: '東京で買う物。候補の店・価格比較と予算合計' }
  ];
  var DEFAULT_BOXES = ['A', 'B', 'C', 'D'];
  var CAUTION_TAGS = ['壊れ物', '割れ物', '天地無用', '水濡れ注意', '精密機器', '重い'];
  var PHOTO_MAX = 1280;
  var PHOTO_QUALITY = 0.8;

  // ---------- 共通 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function num(v) {
    if (v === '' || v == null) return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }
  function yen(n) { return n == null ? '' : '¥' + Math.round(n).toLocaleString('ja-JP'); }
  function fmtSize(it) {
    var p = [it.w, it.d, it.h];
    if (p.every(function (x) { return x == null; })) return '';
    return p.map(function (x) { return x == null ? '?' : x; }).join('×') + 'cm';
  }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }
  function planLabel(id) {
    var p = PLANS.filter(function (x) { return x.id === id; })[0];
    return p ? p.label : '未設定';
  }
  function statusList(plan) { return STATUSES[plan] || []; }
  function statusLabel(it) {
    var s = statusList(it.plan).filter(function (x) { return x[0] === it.status; })[0];
    return s ? s[1] : planLabel(it.plan);
  }
  function isDone(it) {
    var l = statusList(it.plan);
    return l.length ? l[l.length - 1][0] === it.status : it.plan === 'owned';
  }
  function chosenCand(it) {
    var c = (it.candidates || []);
    return c.filter(function (x) { return x.chosen; })[0] || null;
  }
  // 価格：入力された価格 → 採用した候補 → 候補の最安値
  function effectivePrice(it) {
    if (it.price != null) return it.price;
    var ch = chosenCand(it);
    if (ch && ch.price != null) return ch.price;
    var ps = (it.candidates || []).map(function (c) { return c.price; }).filter(function (p) { return p != null; });
    return ps.length ? Math.min.apply(null, ps) : null;
  }
  function warrantyWarn(it) {
    if (!it.warranty) return '';
    var days = Math.round((new Date(it.warranty) - new Date()) / 864e5);
    if (days < 0) return '保証切れ';
    if (days <= 60) return '保証あと' + days + '日';
    return '';
  }
  function catOrder(c) { var i = CATEGORIES.indexOf(c); return i < 0 ? 99 : i; }
  function boxSort(a, b) { return String(a).localeCompare(String(b), 'ja', { numeric: true }); }

  // 写真URLのキャッシュ（itemsを読み直すたびに作り直す）
  var photoUrls = [];
  function photoUrl(it, i) {
    var b = it.photos && it.photos[i || 0];
    if (!b) return '';
    if (!b._url) { b._url = URL.createObjectURL(b); photoUrls.push(b._url); }
    return b._url;
  }

  // ---------- データ ----------
  var items = [];
  function load() {
    return Store.all().then(function (all) {
      photoUrls.forEach(URL.revokeObjectURL);
      photoUrls = [];
      items = all;
      $('count').textContent = items.length + ' 件';
      refreshFormHelpers();
      if (current === 'list') renderList();
      if (current === 'export') updateExport();
    });
  }
  function allBoxes() {
    var s = {};
    DEFAULT_BOXES.forEach(function (b) { s[b] = 1; });
    items.forEach(function (it) { if (it.box) s[it.box] = 1; });
    return Object.keys(s).sort(boxSort);
  }
  function allTagsByCount() {
    var c = {};
    items.forEach(function (it) { (it.tags || []).forEach(function (t) { c[t] = (c[t] || 0) + 1; }); });
    CAUTION_TAGS.forEach(function (t) { if (!c[t]) c[t] = 0; });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; });
  }

  // ========== 入力フォーム ==========
  var form = $('item-form');
  var fs = null; // フォームの状態
  var formUrls = [];

  function freshFormState() {
    return { category: '', plan: '', status: '', box: '', photos: [], cands: [] };
  }

  function chips(el, options, value, onPick, extra) {
    el.innerHTML = '';
    options.forEach(function (o) {
      var id = Array.isArray(o) ? o[0] : (typeof o === 'string' ? o : o.id);
      var label = Array.isArray(o) ? o[1] : (typeof o === 'string' ? o : o.label);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (value === id ? ' on' : '');
      b.textContent = label;
      b.onclick = function () { onPick(value === id ? '' : id); };
      el.appendChild(b);
    });
    if (extra) el.appendChild(extra);
  }

  function renderFormChips() {
    chips($('plan-chips'), PLANS, fs.plan, function (v) {
      fs.plan = v;
      var l = statusList(v);
      if (!l.some(function (s) { return s[0] === fs.status; })) fs.status = l.length ? l[0][0] : '';
      renderFormChips();
    });
    var sl = statusList(fs.plan);
    $('status-field').hidden = !sl.length;
    chips($('status-chips'), sl, fs.status, function (v) { fs.status = v || fs.status; renderFormChips(); });
    chips($('category-chips'), CATEGORIES, fs.category, function (v) { fs.category = v; renderFormChips(); });

    var isMove = fs.plan === 'ship' || fs.plan === 'carry';
    $('box-card').hidden = !isMove && !fs.box;
    var add = document.createElement('button');
    add.type = 'button'; add.className = 'chip add'; add.textContent = '＋ 新しい箱';
    add.onclick = function () {
      var boxes = allBoxes();
      var last = boxes.filter(function (b) { return /^[A-Z]$/.test(b); }).pop() || '@';
      var next = last === 'Z' ? '' : String.fromCharCode(last.charCodeAt(0) + 1);
      var name = prompt('新しい段ボールの名前（例：E、本1）', next);
      if (name && name.trim()) { fs.box = name.trim(); extraBoxes[fs.box] = 1; renderFormChips(); }
    };
    var boxes = allBoxes();
    Object.keys(extraBoxes).forEach(function (b) { if (boxes.indexOf(b) < 0) boxes.push(b); });
    chips($('box-chips'), boxes.sort(boxSort).map(function (b) { return [b, '箱 ' + b]; }), fs.box,
      function (v) { fs.box = v; renderFormChips(); }, add);

    var isBuy = fs.plan === 'buy';
    $('buy-card').hidden = !isBuy;
    $('price-label').textContent = isBuy ? '購入価格（円・決まったら）' : '価格（円）';
    $('photo-label').textContent = isBuy ? '写真（商品画像のスクリーンショットなど）' : '写真';
  }
  var extraBoxes = {};

  function renderPhotos() {
    formUrls.forEach(URL.revokeObjectURL);
    formUrls = [];
    var list = $('photo-list');
    list.innerHTML = '';
    fs.photos.forEach(function (blob, i) {
      var u = URL.createObjectURL(blob);
      formUrls.push(u);
      var d = document.createElement('div');
      d.className = 'photo';
      d.innerHTML = '<img alt="" /><button type="button" aria-label="写真を削除">×</button>';
      d.querySelector('img').src = u;
      d.querySelector('button').onclick = function () { fs.photos.splice(i, 1); renderPhotos(); };
      list.appendChild(d);
    });
  }

  function shrink(file) {
    return new Promise(function (resolve) {
      var img = new Image();
      var u = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, PHOTO_MAX / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob(function (b) { resolve(b || file); }, 'image/jpeg', PHOTO_QUALITY);
      };
      img.onerror = function () { URL.revokeObjectURL(u); resolve(file); };
      img.src = u;
    });
  }
  function onPhotos(e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    Promise.all(files.map(shrink)).then(function (blobs) {
      fs.photos = fs.photos.concat(blobs);
      renderPhotos();
    });
  }
  $('photo-input').addEventListener('change', onPhotos);
  $('photo-camera').addEventListener('change', onPhotos);

  // --- 候補（買う物） ---
  function renderCands() {
    var wrap = $('cand-list');
    wrap.innerHTML = '';
    fs.cands.forEach(function (c, i) {
      var d = document.createElement('div');
      d.className = 'cand' + (c.chosen ? ' chosen' : '');
      d.innerHTML =
        '<input data-k="name" placeholder="店・商品名（例：ニトリ Nポケット）" />' +
        '<input data-k="price" type="number" inputmode="numeric" placeholder="価格" />' +
        '<input data-k="url" class="wide" type="url" inputmode="url" placeholder="URL（任意）" />' +
        '<input data-k="note" class="wide" placeholder="メモ（サイズ・送料・色など）" />' +
        '<div class="cand-actions">' +
        '<button type="button" class="link" data-act="choose">' + (c.chosen ? '★ 採用中' : '☆ これにする') + '</button>' +
        (c.url ? '<a class="link" href="' + esc(c.url) + '" target="_blank" rel="noopener">開く ↗</a>' : '<span></span>') +
        '<button type="button" class="link" data-act="del" style="color:var(--danger)">削除</button>' +
        '</div>';
      d.querySelectorAll('input').forEach(function (inp) {
        var k = inp.dataset.k;
        inp.value = c[k] == null ? '' : c[k];
        inp.addEventListener('input', function () { c[k] = k === 'price' ? num(inp.value) : inp.value; });
        if (k === 'url') inp.addEventListener('change', renderCands);
      });
      d.querySelector('[data-act=choose]').onclick = function () {
        var was = c.chosen;
        fs.cands.forEach(function (x) { x.chosen = false; });
        c.chosen = !was;
        if (c.chosen && fs.status === 'planned') { fs.status = 'decided'; renderFormChips(); }
        renderCands();
      };
      d.querySelector('[data-act=del]').onclick = function () { fs.cands.splice(i, 1); renderCands(); };
      wrap.appendChild(d);
    });
  }
  $('btn-add-cand').onclick = function () {
    fs.cands.push({ name: '', price: null, url: '', note: '', chosen: false });
    renderCands();
    var last = $('cand-list').lastElementChild;
    if (last) last.querySelector('input').focus();
  };

  // --- タグ候補 ---
  function parseTags(s) {
    return (s || '').split(/[\s,、，#]+/).map(function (t) { return t.trim(); })
      .filter(function (t, i, a) { return t && a.indexOf(t) === i; });
  }
  function renderTagSuggest() {
    var cur = parseTags(form.tags.value);
    var el = $('tag-suggest');
    el.innerHTML = '';
    allTagsByCount().filter(function (t) { return cur.indexOf(t) < 0; }).slice(0, 12).forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.textContent = '＋' + t;
      b.onclick = function () {
        form.tags.value = parseTags(form.tags.value).concat(t).join(' ');
        renderTagSuggest();
      };
      el.appendChild(b);
    });
  }
  form.tags.addEventListener('input', renderTagSuggest);

  function refreshFormHelpers() {
    var locs = {};
    items.forEach(function (it) { if (it.location) locs[it.location] = 1; });
    $('location-list').innerHTML = Object.keys(locs).map(function (l) {
      return '<option value="' + esc(l) + '"></option>';
    }).join('');
    renderTagSuggest();
    if (fs) renderFormChips();
  }

  var TEXT_FIELDS = ['name', 'location', 'notes', 'spaceNote', 'store', 'purchaseDate', 'warranty', 'model', 'manualUrl'];
  var NUM_FIELDS = ['qty', 'weight', 'w', 'd', 'h', 'price'];

  function resetForm(keep) {
    var prev = fs;
    form.reset();
    form.id.value = '';
    fs = freshFormState();
    // 続けて登録しやすいように、どうする？・カテゴリ・箱・場所は引き継ぐ
    if (keep && prev) {
      fs.plan = prev.plan; fs.status = prev.status; fs.category = prev.category; fs.box = prev.box;
      form.location.value = keep.location || '';
    }
    $('owned-card').open = false;
    renderFormChips();
    renderPhotos();
    renderCands();
    renderTagSuggest();
    $('btn-save').textContent = '保存する';
    $('btn-delete').hidden = true;
    if (current === 'input') $('title').textContent = TITLES.input;
  }

  function fillForm(it) {
    resetForm();
    form.id.value = it.id;
    TEXT_FIELDS.forEach(function (k) { form[k].value = it[k] || ''; });
    NUM_FIELDS.forEach(function (k) { form[k].value = it[k] == null ? '' : it[k]; });
    form.tags.value = (it.tags || []).join(' ');
    fs.category = it.category || '';
    fs.plan = it.plan || '';
    fs.status = it.status || '';
    fs.box = it.box || '';
    fs.photos = (it.photos || []).slice();
    fs.cands = (it.candidates || []).map(function (c) { return Object.assign({}, c); });
    $('owned-card').open = !!(it.store || it.purchaseDate || it.warranty || it.model || it.manualUrl);
    renderFormChips();
    renderPhotos();
    renderCands();
    renderTagSuggest();
    $('btn-save').textContent = '更新する';
    $('btn-delete').hidden = false;
    showView('input');
    $('title').textContent = '「' + it.name + '」を編集';
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = form.name.value.trim();
    if (!name) { form.name.focus(); return; }
    var id = form.id.value;
    var old = id ? items.filter(function (x) { return x.id === id; })[0] : null;
    var it = old ? Object.assign({}, old) : {};
    it.name = name;
    TEXT_FIELDS.forEach(function (k) { if (k !== 'name') it[k] = form[k].value.trim(); });
    NUM_FIELDS.forEach(function (k) { it[k] = num(form[k].value); });
    it.category = fs.category;
    it.plan = fs.plan;
    it.status = fs.status;
    it.box = fs.box;
    it.tags = parseTags(form.tags.value);
    it.photos = fs.photos;
    it.candidates = fs.cands.filter(function (c) { return c.name || c.price != null || c.url; });
    var loc = it.location;
    Store.put(it).then(function () {
      toast(id ? '更新しました' : '保存しました');
      if (id) { resetForm(); showView('list'); } else { resetForm({ location: loc }); window.scrollTo(0, 0); }
      return load();
    }).catch(function (err) { alert('保存に失敗しました: ' + err); });
  });

  $('btn-reset').addEventListener('click', function () { resetForm(); });
  $('btn-delete').addEventListener('click', function () {
    var id = form.id.value;
    if (!id || !confirm('「' + form.name.value + '」を削除しますか？')) return;
    Store.remove(id).then(function () { toast('削除しました'); resetForm(); showView('list'); return load(); });
  });

  // ========== リスト ==========
  var ls = { group: 'all', q: '', mode: 'card', f: { category: [], status: [], box: [], tag: [], location: [] } };
  var FILTER_DEFS = [
    { key: 'category', label: 'カテゴリ', get: function (it) { return it.category ? [it.category] : []; } },
    { key: 'status', label: '状態', get: function (it) { return [statusLabel(it)]; } },
    { key: 'box', label: '段ボール', get: function (it) { return it.box ? ['箱 ' + it.box] : []; } },
    { key: 'tag', label: 'タグ', get: function (it) { return it.tags || []; } },
    { key: 'location', label: '場所', get: function (it) { return it.location ? [it.location] : []; } }
  ];

  function matchQ(it, q) {
    if (!q) return true;
    var hay = [it.name, it.notes, it.location, it.category, it.box, it.store, it.model, it.spaceNote,
      (it.tags || []).join(' '), (it.candidates || []).map(function (c) { return c.name + ' ' + c.note; }).join(' ')]
      .join(' ').toLowerCase();
    return q.toLowerCase().split(/\s+/).every(function (w) { return hay.indexOf(w) >= 0; });
  }
  function baseFiltered() {
    var g = GROUPS.filter(function (x) { return x.id === ls.group; })[0];
    return items.filter(function (it) { return g.test(it) && matchQ(it, ls.q); });
  }
  function filtered() {
    return baseFiltered().filter(function (it) {
      return FILTER_DEFS.every(function (d) {
        var sel = ls.f[d.key];
        if (!sel.length) return true;
        var vals = d.get(it);
        return sel.some(function (s) { return vals.indexOf(s) >= 0; });
      });
    }).sort(function (a, b) {
      return catOrder(a.category) - catOrder(b.category) || a.name.localeCompare(b.name, 'ja');
    });
  }
  function activeFilterCount() {
    return FILTER_DEFS.reduce(function (n, d) { return n + ls.f[d.key].length; }, 0);
  }

  function renderGroupSeg() {
    var el = $('group-seg');
    el.innerHTML = '';
    GROUPS.forEach(function (g) {
      var n = items.filter(g.test).length;
      var b = document.createElement('button');
      b.className = ls.group === g.id ? 'on' : '';
      b.innerHTML = esc(g.label) + '<span class="n">' + n + '</span>';
      b.onclick = function () { ls.group = g.id; renderList(); };
      el.appendChild(b);
    });
  }

  function renderFilters() {
    var base = baseFiltered();
    var wrap = $('filter-groups');
    wrap.innerHTML = '';
    FILTER_DEFS.forEach(function (d) {
      var counts = {};
      base.forEach(function (it) { d.get(it).forEach(function (v) { counts[v] = (counts[v] || 0) + 1; }); });
      ls.f[d.key].forEach(function (v) { if (!counts[v]) counts[v] = 0; });
      var keys = Object.keys(counts);
      if (!keys.length) return;
      if (d.key === 'category') keys.sort(function (a, b) { return catOrder(a) - catOrder(b); });
      else if (d.key === 'box') keys.sort(boxSort);
      else keys.sort(function (a, b) { return counts[b] - counts[a]; });
      var g = document.createElement('div');
      g.className = 'filter-group';
      g.innerHTML = '<span>' + d.label + '</span>';
      var c = document.createElement('div');
      c.className = 'chips';
      keys.forEach(function (k) {
        var on = ls.f[d.key].indexOf(k) >= 0;
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'chip' + (on ? ' on' : '');
        b.textContent = k + ' ' + counts[k];
        b.onclick = function () {
          var arr = ls.f[d.key];
          if (on) arr.splice(arr.indexOf(k), 1); else arr.push(k);
          renderList();
        };
        c.appendChild(b);
      });
      g.appendChild(c);
      wrap.appendChild(g);
    });
    $('filter-badge').textContent = activeFilterCount() || '';
  }

  function totals(list) {
    var qty = 0, kg = 0, money = 0, hasKg = false, hasMoney = false;
    list.forEach(function (it) {
      var q = it.qty == null ? 1 : it.qty;
      qty += q;
      if (it.weight != null) { kg += it.weight * q; hasKg = true; }
      var p = effectivePrice(it);
      if (p != null) { money += p; hasMoney = true; }
    });
    return { count: list.length, qty: qty, kg: hasKg ? Math.round(kg * 10) / 10 : null, money: hasMoney ? money : null };
  }

  function renderSummary(list) {
    var t = totals(list);
    $('summary').innerHTML =
      '<div><b>' + t.count + '</b><small>件</small></div>' +
      '<div><b>' + t.qty + '</b><small>個</small></div>' +
      '<div><b>' + (t.kg == null ? '–' : t.kg) + '</b><small>kg</small></div>' +
      '<div><b>' + (t.money == null ? '–' : yen(t.money)) + '</b><small>金額</small></div>';
  }

  function cardHTML(it) {
    var u = photoUrl(it);
    var p = effectivePrice(it);
    var ch = chosenCand(it);
    var sub = [it.category, it.location].filter(Boolean).join(' · ');
    var extra = [];
    if (it.qty > 1) extra.push('×' + it.qty);
    if (fmtSize(it)) extra.push(fmtSize(it));
    var ww = warrantyWarn(it);
    return '<div class="item-card" data-id="' + it.id + '">' +
      '<div class="ph">' + (u ? '<img loading="lazy" src="' + u + '" alt="" />' : '<div class="nph">📦</div>') +
      (it.box ? '<span class="boxmark">箱 ' + esc(it.box) + '</span>' : '') + '</div>' +
      '<div class="body">' +
      '<div class="nm">' + esc(it.name) + '</div>' +
      (sub ? '<div class="sub">' + esc(sub) + '</div>' : '') +
      (extra.length ? '<div class="sub">' + esc(extra.join(' / ')) + '</div>' : '') +
      (p != null ? '<div class="price">' + yen(p) + (ch && it.price == null ? ' <span class="sub">' + esc(ch.name) + '</span>' : '') +
        (it.plan === 'buy' && (it.candidates || []).length > 1 ? ' <span class="sub">候補' + it.candidates.length + '</span>' : '') + '</div>' : '') +
      (ww ? '<div class="warn">⚠ ' + ww + '</div>' : '') +
      '<button type="button" class="status-pill' + (isDone(it) ? ' done' : '') + '" data-adv="' + it.id + '">' +
      esc(statusLabel(it)) + (statusList(it.plan).length ? ' ›' : '') + '</button>' +
      '</div></div>';
  }

  function tableHTML(list) {
    return '<div class="table-wrap"><table class="list"><thead><tr>' +
      '<th>名前</th><th>状態</th><th>箱</th><th class="num">個数</th><th>サイズ</th><th class="num">kg</th><th class="num">価格</th><th>カテゴリ</th><th>場所</th>' +
      '</tr></thead><tbody>' +
      list.map(function (it) {
        return '<tr data-id="' + it.id + '"><td>' + esc(it.name) + '</td><td>' + esc(statusLabel(it)) + '</td><td>' + esc(it.box || '') +
          '</td><td class="num">' + (it.qty == null ? '' : it.qty) + '</td><td>' + fmtSize(it) +
          '</td><td class="num">' + (it.weight == null ? '' : it.weight) + '</td><td class="num">' + yen(effectivePrice(it)) +
          '</td><td>' + esc(it.category || '') + '</td><td>' + esc(it.location || '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function byBox(list) {
    var g = {};
    list.forEach(function (it) {
      var k = it.box || '';
      (g[k] = g[k] || []).push(it);
    });
    return g;
  }

  function boxHTML(list) {
    var g = byBox(list);
    var keys = Object.keys(g).filter(Boolean).sort(boxSort);
    if (g['']) keys.push('');
    return keys.map(function (k) {
      var t = totals(g[k]);
      return '<div class="box-group"><h3>' +
        (k ? '<span class="letter">' + esc(k) + '</span>' : '段ボールなし') +
        '<small>' + t.count + '件 / ' + t.qty + '個' + (t.kg != null ? ' / ' + t.kg + 'kg' : '') + '</small></h3>' +
        '<div class="items">' + g[k].map(cardHTML).join('') + '</div></div>';
    }).join('');
  }

  function renderList() {
    renderGroupSeg();
    renderFilters();
    var list = filtered();
    renderSummary(list);
    document.querySelectorAll('#mode-seg button').forEach(function (b) { b.classList.toggle('on', b.dataset.mode === ls.mode); });
    var body = $('list-body');
    if (!items.length) { body.innerHTML = '<div class="empty">まだ登録がありません。<br>「入力」から追加してください。</div>'; return; }
    if (!list.length) { body.innerHTML = '<div class="empty">条件に合うものがありません</div>'; return; }
    if (ls.mode === 'table') body.innerHTML = tableHTML(list);
    else if (ls.mode === 'box') body.innerHTML = boxHTML(list);
    else body.innerHTML = '<div class="items">' + list.map(cardHTML).join('') + '</div>';
  }

  $('list-body').addEventListener('click', function (e) {
    var adv = e.target.closest('[data-adv]');
    if (adv) {
      var it = items.filter(function (x) { return x.id === adv.dataset.adv; })[0];
      var l = statusList(it.plan);
      if (!l.length) return;
      var i = l.map(function (s) { return s[0]; }).indexOf(it.status);
      var next = l[(i + 1) % l.length];
      var copy = Object.assign({}, it, { status: next[0] });
      Store.put(copy).then(function () { toast('「' + it.name + '」→ ' + next[1]); return load(); });
      return;
    }
    var row = e.target.closest('[data-id]');
    if (row) {
      var item = items.filter(function (x) { return x.id === row.dataset.id; })[0];
      if (item) fillForm(item);
    }
  });
  var qTimer;
  $('search').addEventListener('input', function (e) {
    clearTimeout(qTimer);
    qTimer = setTimeout(function () { ls.q = e.target.value.trim(); renderList(); }, 150);
  });
  $('mode-seg').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) { ls.mode = b.dataset.mode; renderList(); }
  });
  $('btn-clear-filter').onclick = function () {
    FILTER_DEFS.forEach(function (d) { ls.f[d.key] = []; });
    renderList();
  };

  // ========== 出力 ==========
  var ex = { src: 'filtered', format: 'photo' };

  function renderFormats() {
    var el = $('format-list');
    el.innerHTML = '';
    FORMATS.forEach(function (f) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'format' + (ex.format === f.id ? ' on' : '');
      b.innerHTML = '<span class="ic">' + f.ic + '</span><span><b>' + esc(f.label) + '</b><small>' + esc(f.desc) + '</small></span>';
      b.onclick = function () { ex.format = f.id; renderFormats(); updateExport(); };
      el.appendChild(b);
    });
  }
  function exportItems() {
    var list = ex.src === 'all' ? items.slice().sort(function (a, b) {
      return catOrder(a.category) - catOrder(b.category) || a.name.localeCompare(b.name, 'ja');
    }) : filtered();
    if (ex.format === 'movers') list = list.filter(function (it) { return it.plan === 'ship' || it.plan === 'carry'; });
    if (ex.format === 'labels') list = list.filter(function (it) { return it.box; });
    if (ex.format === 'shopping') list = list.filter(function (it) { return it.plan === 'buy'; });
    return list;
  }
  function filterDesc() {
    if (ex.src === 'all') return 'すべて';
    var g = GROUPS.filter(function (x) { return x.id === ls.group; })[0].label;
    var parts = [g];
    if (ls.q) parts.push('「' + ls.q + '」');
    FILTER_DEFS.forEach(function (d) { if (ls.f[d.key].length) parts.push(d.label + '：' + ls.f[d.key].join('・')); });
    return parts.join(' / ');
  }
  function updateExport() {
    document.querySelectorAll('#src-seg button').forEach(function (b) { b.classList.toggle('on', b.dataset.src === ex.src); });
    var n = exportItems().length;
    $('src-hint').textContent = (ex.src === 'filtered' ? '条件：' + filterDesc() + ' → ' : '') + n + ' 件が対象' +
      (ex.format === 'labels' ? '（段ボールが付いている物）' : ex.format === 'movers' ? '（送る・手持ちの物）' : ex.format === 'shopping' ? '（買う物）' : '');
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (e) {
        $('storage-info').textContent = '使用中のデータ量：約 ' + (e.usage / 1048576).toFixed(1) + ' MB';
      });
    }
  }
  $('src-seg').addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) { ex.src = b.dataset.src; updateExport(); }
  });

  function today() {
    var d = new Date();
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  }
  function chunk(arr, n) {
    var out = [];
    for (var i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out.length ? out : [[]];
  }
  // 各ページの見出し（ページ番号付き）
  function pageHead(title, total, i, n) {
    return (n > 1 ? '<span class="pno">' + (i + 1) + ' / ' + n + '</span>' : '') +
      '<h1>' + esc(title) + '</h1><div class="meta">' + today() + ' 作成 ・ ' + total + '件 ・ 条件：' + esc(filterDesc()) + '</div>';
  }
  function ph(it) {
    var u = photoUrl(it);
    return '<div class="p-ph"' + (u ? ' style="background-image:url(\'' + u + '\')"' : '') + '></div>';
  }
  function sortByCat(list) {
    return list.slice().sort(function (a, b) {
      return catOrder(a.category) - catOrder(b.category) || a.name.localeCompare(b.name, 'ja');
    });
  }

  // 各形式は { title, pages: [html, ...] } を返す
  function buildPhoto(list) {
    list = sortByCat(list);
    var t = totals(list);
    var pages = chunk(list, 10);
    return {
      title: '持ち物一覧',
      pages: pages.map(function (its, pi) {
        var html = pageHead('持ち物一覧', list.length, pi, pages.length);
        var lastCat = null, open = false;
        its.forEach(function (it) {
          var cat = it.category || 'その他';
          if (cat !== lastCat) {
            if (open) html += '</div>';
            html += '<div class="p-section">' + esc(cat) + '</div><div class="p-items">';
            open = true; lastCat = cat;
          }
          var lines = [
            statusLabel(it) + (it.box ? '　箱 ' + it.box : ''),
            [it.qty != null ? it.qty + '個' : '', fmtSize(it), it.weight != null ? it.weight + 'kg' : ''].filter(Boolean).join(' / '),
            it.location, effectivePrice(it) != null ? yen(effectivePrice(it)) : '',
            (it.tags || []).length ? '#' + it.tags.join(' #') : '', it.notes
          ].filter(Boolean);
          html += '<div class="p-item">' + ph(it) + '<div class="txt"><b>' + esc(it.name) + '</b>' + lines.map(esc).join('<br>') + '</div></div>';
        });
        if (open) html += '</div>';
        if (pi === pages.length - 1) {
          html += '<div class="p-total">合計：' + t.count + '件 / ' + t.qty + '個' + (t.kg != null ? ' / ' + t.kg + 'kg' : '') + (t.money != null ? ' / ' + yen(t.money) : '') + '</div>';
        }
        return html;
      })
    };
  }

  function buildMovers(list) {
    list = list.slice().sort(function (a, b) {
      if (!a.box !== !b.box) return a.box ? -1 : 1; // 箱なしは最後
      return boxSort(a.box || '', b.box || '') || catOrder(a.category) - catOrder(b.category);
    });
    var t = totals(list);
    var pages = chunk(list, 28);
    var title = '家財リスト（熊本 → 東京）';
    return {
      title: '家財リスト',
      pages: pages.map(function (its, pi) {
        var start = pi * 28;
        return pageHead(title, list.length, pi, pages.length) +
          '<table><thead><tr><th class="num">No</th><th>品名</th><th>カテゴリ</th><th class="num">個数</th><th>サイズ(幅×奥×高)</th><th class="num">kg</th><th>箱</th><th>運び方</th><th>備考</th></tr></thead><tbody>' +
          its.map(function (it, i) {
            return '<tr><td class="num">' + (start + i + 1) + '</td><td>' + esc(it.name) + '</td><td>' + esc(it.category || '') +
              '</td><td class="num">' + (it.qty == null ? '' : it.qty) + '</td><td>' + fmtSize(it) +
              '</td><td class="num">' + (it.weight == null ? '' : it.weight) + '</td><td>' + esc(it.box || '') +
              '</td><td>' + esc(planLabel(it.plan)) + '</td><td>' +
              esc([(it.tags || []).filter(function (x) { return CAUTION_TAGS.indexOf(x) >= 0; }).join(' '), it.notes].filter(Boolean).join(' ')) + '</td></tr>';
          }).join('') + '</tbody>' +
          (pi === pages.length - 1 ? '<tfoot><tr><td></td><td colspan="2">合計 ' + t.count + '件</td><td class="num">' + t.qty + '</td><td></td><td class="num">' +
            (t.kg == null ? '' : t.kg) + '</td><td colspan="3">段ボール ' + Object.keys(byBox(list)).filter(Boolean).length + '箱</td></tr></tfoot>' : '') +
          '</table>';
      })
    };
  }

  function buildLabels(list) {
    var g = byBox(list);
    var keys = Object.keys(g).filter(Boolean).sort(boxSort);
    return {
      title: '段ボールラベル',
      names: keys.map(function (k) { return '箱' + k; }),
      pages: keys.map(function (k) {
        var its = g[k];
        var caution = {};
        its.forEach(function (it) { (it.tags || []).forEach(function (t) { if (CAUTION_TAGS.indexOf(t) >= 0) caution[t] = 1; }); });
        var t = totals(its);
        return '<div class="p-label"><div class="big">' + esc(k) + '</div>' +
          '<div class="to">熊本 → 東京　' + t.count + '件 / ' + t.qty + '個' + (t.kg != null ? ' / 約' + t.kg + 'kg' : '') + '</div>' +
          (Object.keys(caution).length ? '<div class="tags">⚠ ' + esc(Object.keys(caution).join('・')) + '</div>' : '') +
          '<ul>' + its.map(function (it) { return '<li>' + esc(it.name) + (it.qty > 1 ? ' ×' + it.qty : '') + '</li>'; }).join('') + '</ul></div>';
      })
    };
  }

  function buildShopping(list) {
    list = sortByCat(list);
    var total = 0, undecided = 0;
    list.forEach(function (it) { var p = effectivePrice(it); if (p != null) total += p; else undecided++; });
    var pages = chunk(list, 5);
    return {
      title: '買い物リスト',
      pages: pages.map(function (its, pi) {
        var html = pageHead('東京で買う物リスト', list.length, pi, pages.length);
        if (pi === 0) html += '<p style="margin:0 0 12px;font-size:17px"><b>予算合計：' + yen(total) + '</b>' + (undecided ? '（ほか価格未定 ' + undecided + '件）' : '') + '</p>';
        return html + its.map(function (it, i) {
          var p = effectivePrice(it);
          var cands = (it.candidates || []).map(function (c) {
            return '<tr class="' + (c.chosen ? 'chosen' : '') + '"><td>' + (c.chosen ? '★ ' : '') + esc(c.name) + '</td><td class="num">' + yen(c.price) +
              '</td><td>' + esc(c.note || '') + (c.url ? '<div class="p-url">' + esc(c.url) + '</div>' : '') + '</td></tr>';
          }).join('');
          return '<div class="p-buy"><div class="head">' + ph(it) + '<div class="txt">' +
            '<b>□ ' + (pi * 5 + i + 1) + '. ' + esc(it.name) + '</b>' +
            esc([it.category, statusLabel(it), p != null ? '予定 ' + yen(p) : '価格未定'].filter(Boolean).join(' / ')) +
            (it.spaceNote ? '<br>置き場所：' + esc(it.spaceNote) : '') + (fmtSize(it) ? '<br>サイズ：' + fmtSize(it) : '') +
            (it.notes ? '<br>' + esc(it.notes) : '') + '</div></div>' +
            (cands ? '<table><thead><tr><th>候補</th><th class="num">価格</th><th>メモ・URL</th></tr></thead><tbody>' + cands + '</tbody></table>' : '') +
            '</div>';
        }).join('');
      })
    };
  }

  // --- HTML → 画像 ---
  var H2C_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js';
  function loadH2C() {
    if (window.html2canvas) return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = H2C_URL;
      s.onload = resolve;
      s.onerror = function () { s.remove(); reject(new Error('画像作成の部品を読み込めませんでした。通信状態を確認してもう一度試してください。')); };
      document.head.appendChild(s);
    });
  }
  function renderPage(html) {
    var area = $('render-area');
    area.innerHTML = '<div class="page">' + html + '</div>';
    var page = area.firstChild;
    return html2canvas(page, {
      scale: 2, backgroundColor: '#ffffff', logging: false,
      windowWidth: 640, scrollX: 0, scrollY: 0
    }).then(function (canvas) {
      return new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.9); });
    });
  }

  var outFiles = [];
  var outUrls = [];
  function clearOutput() {
    outUrls.forEach(URL.revokeObjectURL);
    outUrls = []; outFiles = [];
    $('img-area').innerHTML = '';
  }

  $('btn-preview').onclick = function () {
    var list = exportItems();
    if (!list.length) { toast('対象がありません'); return; }
    var doc = { photo: buildPhoto, movers: buildMovers, labels: buildLabels, shopping: buildShopping }[ex.format](list);
    var d = new Date();
    var stamp = (d.getMonth() + 1) + '月' + d.getDate() + '日';
    clearOutput();
    $('btn-save-images').disabled = true;
    $('print-overlay').hidden = false;
    $('print-overlay').scrollTop = 0;
    var status = $('img-status');
    status.textContent = '準備中…';
    loadH2C().then(function () {
      return doc.pages.reduce(function (p, html, i) {
        return p.then(function () {
          status.textContent = '画像を作成中… ' + (i + 1) + ' / ' + doc.pages.length;
          return renderPage(html).then(function (blob) {
            var name = doc.names ? doc.title + '_' + doc.names[i] : doc.title + (doc.pages.length > 1 ? '_' + (i + 1) : '');
            var file = new File([blob], name + '_' + stamp + '.jpg', { type: 'image/jpeg' });
            outFiles.push(file);
            var u = URL.createObjectURL(file);
            outUrls.push(u);
            var img = document.createElement('img');
            img.src = u; img.alt = name;
            $('img-area').appendChild(img);
          });
        });
      }, Promise.resolve());
    }).then(function () {
      $('render-area').innerHTML = '';
      status.textContent = outFiles.length + '枚できました。「写真に保存」→「' + (outFiles.length > 1 ? outFiles.length + '枚の画像を保存' : '画像を保存') + '」でカメラロールへ（画像の長押しでも保存できます）';
      $('btn-save-images').disabled = false;
    }).catch(function (err) {
      $('render-area').innerHTML = '';
      status.textContent = '作成に失敗しました：' + (err && err.message || err);
    });
  };
  $('btn-print-close').onclick = function () { $('print-overlay').hidden = true; clearOutput(); };
  $('btn-save-images').onclick = function () {
    if (!outFiles.length) return;
    if (navigator.canShare && navigator.canShare({ files: outFiles })) {
      navigator.share({ files: outFiles }).catch(function () {});
    } else {
      outFiles.forEach(function (f, i) {
        var a = document.createElement('a');
        a.href = outUrls[i]; a.download = f.name;
        document.body.appendChild(a); a.click(); a.remove();
      });
    }
  };

  // --- バックアップ ---
  var backupFile = null;
  $('btn-backup').onclick = function () {
    var btn = $('btn-backup');
    btn.disabled = true; btn.textContent = '作成中…';
    Store.exportJSON().then(function (json) {
      var d = new Date();
      var name = 'hikkoshi-backup-' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '.json';
      backupFile = new File([json], name, { type: 'application/json' });
      $('btn-backup-save').hidden = false;
      $('btn-backup-save').textContent = '保存・共有する（' + (backupFile.size / 1048576).toFixed(1) + ' MB）';
    }).catch(function (e) { alert('作成に失敗しました: ' + e); })
      .then(function () { btn.disabled = false; btn.textContent = 'バックアップを作成'; });
  };
  $('btn-backup-save').onclick = function () {
    if (!backupFile) return;
    if (navigator.canShare && navigator.canShare({ files: [backupFile] })) {
      navigator.share({ files: [backupFile], title: backupFile.name }).catch(function () {});
    } else {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(backupFile);
      a.download = backupFile.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    }
  };
  $('restore-input').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (!confirm('バックアップ「' + f.name + '」を読み込みます。\n今のデータは残したまま、同じアイテムは新しい方で更新します。よろしいですか？')) return;
    f.text().then(function (txt) { return Store.importJSON(txt, 'merge'); })
      .then(function (n) { toast(n + '件を読み込みました'); return load(); })
      .catch(function (err) { alert('読み込みに失敗しました: ' + err.message); });
  });

  // ========== 画面切り替え ==========
  var current = 'input';
  var TITLES = { input: '持ち物を登録', list: '持ち物リスト', export: '出力・バックアップ' };
  function showView(v) {
    current = v;
    document.querySelectorAll('.tabbar button').forEach(function (b) { b.classList.toggle('active', b.dataset.view === v); });
    document.querySelectorAll('.view').forEach(function (s) { s.classList.toggle('active', s.id === 'view-' + v); });
    $('title').textContent = TITLES[v];
    if (v === 'list') renderList();
    if (v === 'export') updateExport();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.tabbar button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (btn.dataset.view === 'input' && current === 'input' && form.id.value) resetForm();
      showView(btn.dataset.view);
    });
  });

  // オフラインでも開けるように
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }

  resetForm();
  renderFormats();
  showView('input');
  Store.migrate().catch(function () {}).then(load);
})();
