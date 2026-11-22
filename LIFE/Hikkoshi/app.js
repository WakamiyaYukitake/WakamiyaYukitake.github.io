/* Hikkoshi — 入力フォーム */
(function () {
  'use strict';

  var CATEGORIES = ['家具', '家電', '洋服', '食器・キッチン', '日用品', '寝具', '本・書類', '趣味', 'その他'];
  var PLANS = [
    { id: 'ship', label: '東京へ送る' },
    { id: 'carry', label: '手持ちで運ぶ' },
    { id: 'buy', label: '東京で買う' },
    { id: 'sell', label: '売る' },
    { id: 'discard', label: '処分' },
    { id: 'pending', label: '未定' },
    { id: 'owned', label: '東京にある' }
  ];
  var PHOTO_MAX = 1280;     // 長辺px
  var PHOTO_QUALITY = 0.8;

  var form = document.getElementById('item-form');
  var state = { category: '', plan: '', photos: [] }; // photos: Blob[]
  var urls = [];

  function $(id) { return document.getElementById(id); }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.remove('show'); }, 1800);
  }

  function renderChips(el, options, key) {
    el.innerHTML = '';
    options.forEach(function (o) {
      var id = typeof o === 'string' ? o : o.id;
      var label = typeof o === 'string' ? o : o.label;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (state[key] === id ? ' on' : '');
      b.textContent = label;
      b.onclick = function () {
        state[key] = state[key] === id ? '' : id;
        renderChips(el, options, key);
      };
      el.appendChild(b);
    });
  }

  function renderPhotos() {
    urls.forEach(URL.revokeObjectURL);
    urls = [];
    var list = $('photo-list');
    list.innerHTML = '';
    state.photos.forEach(function (blob, i) {
      var u = URL.createObjectURL(blob);
      urls.push(u);
      var d = document.createElement('div');
      d.className = 'photo';
      d.innerHTML = '<img alt="" /><button type="button" aria-label="写真を削除">×</button>';
      d.querySelector('img').src = u;
      d.querySelector('button').onclick = function () {
        state.photos.splice(i, 1);
        renderPhotos();
      };
      list.appendChild(d);
    });
  }

  // 写真を縮小してJPEGにする（容量節約）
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

  $('photo-input').addEventListener('change', function (e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    Promise.all(files.map(shrink)).then(function (blobs) {
      state.photos = state.photos.concat(blobs);
      renderPhotos();
    });
  });

  function num(v) {
    if (v === '' || v == null) return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  function parseTags(s) {
    return (s || '').split(/[\s,、，#]+/).map(function (t) { return t.trim(); })
      .filter(function (t, i, a) { return t && a.indexOf(t) === i; });
  }

  function resetForm() {
    form.reset();
    form.id.value = '';
    state = { category: '', plan: '', photos: [] };
    renderChips($('category-chips'), CATEGORIES, 'category');
    renderChips($('plan-chips'), PLANS, 'plan');
    renderPhotos();
    $('btn-save').textContent = '保存する';
  }

  function fillForm(item) {
    resetForm();
    form.id.value = item.id;
    ['name', 'qty', 'weight', 'w', 'd', 'h', 'location', 'price', 'notes'].forEach(function (k) {
      form[k].value = item[k] == null ? '' : item[k];
    });
    form.tags.value = (item.tags || []).join(' ');
    state.category = item.category || '';
    state.plan = item.plan || '';
    state.photos = (item.photos || []).slice();
    renderChips($('category-chips'), CATEGORIES, 'category');
    renderChips($('plan-chips'), PLANS, 'plan');
    renderPhotos();
    $('btn-save').textContent = '更新する';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var name = form.name.value.trim();
    if (!name) { form.name.focus(); return; }
    var id = form.id.value;
    var base = id ? Store.get(id) : Promise.resolve(null);
    base.then(function (old) {
      var item = old || {};
      item.name = name;
      item.category = state.category;
      item.plan = state.plan;
      item.qty = num(form.qty.value);
      item.weight = num(form.weight.value);
      item.w = num(form.w.value);
      item.d = num(form.d.value);
      item.h = num(form.h.value);
      item.location = form.location.value.trim();
      item.price = num(form.price.value);
      item.tags = parseTags(form.tags.value);
      item.notes = form.notes.value.trim();
      item.photos = state.photos;
      return Store.put(item);
    }).then(function () {
      toast(id ? '更新しました' : '保存しました');
      resetForm();
      refresh();
    }).catch(function (err) {
      alert('保存に失敗しました: ' + err);
    });
  });

  $('btn-reset').addEventListener('click', resetForm);

  var recentUrls = [];
  function planLabel(id) {
    var p = PLANS.filter(function (x) { return x.id === id; })[0];
    return p ? p.label : '';
  }

  function refresh() {
    Store.all().then(function (items) {
      $('count').textContent = items.length + ' 件';

      // 場所の候補
      var locs = {};
      items.forEach(function (it) { if (it.location) locs[it.location] = 1; });
      $('location-list').innerHTML = Object.keys(locs).map(function (l) {
        var o = document.createElement('option'); o.value = l; return o.outerHTML;
      }).join('');

      recentUrls.forEach(URL.revokeObjectURL);
      recentUrls = [];
      var ul = $('recent');
      ul.innerHTML = '';
      items.slice(0, 10).forEach(function (it) {
        var li = document.createElement('li');
        var img = document.createElement(it.photos && it.photos[0] ? 'img' : 'div');
        img.className = 'thumb';
        if (it.photos && it.photos[0]) {
          var u = URL.createObjectURL(it.photos[0]);
          recentUrls.push(u);
          img.src = u;
        }
        var meta = document.createElement('div');
        meta.className = 'meta';
        var b = document.createElement('b');
        b.textContent = it.name + (it.qty > 1 ? ' ×' + it.qty : '');
        var sm = document.createElement('small');
        sm.textContent = [it.category, planLabel(it.plan), it.location].filter(Boolean).join(' / ');
        meta.appendChild(b); meta.appendChild(sm);
        var edit = document.createElement('button');
        edit.type = 'button'; edit.textContent = '編集';
        edit.onclick = function () { fillForm(it); };
        var del = document.createElement('button');
        del.type = 'button'; del.textContent = '削除';
        del.onclick = function () {
          if (!confirm('「' + it.name + '」を削除しますか？')) return;
          Store.remove(it.id).then(refresh);
        };
        li.appendChild(img); li.appendChild(meta); li.appendChild(edit); li.appendChild(del);
        ul.appendChild(li);
      });
      if (!items.length) ul.innerHTML = '<li><div class="meta"><small>まだ登録がありません</small></div></li>';
    });
  }

  // タブ切り替え
  document.querySelectorAll('.tabbar button').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('.tabbar button').forEach(function (b) { b.classList.toggle('active', b === btn); });
      document.querySelectorAll('.view').forEach(function (v) {
        v.classList.toggle('active', v.id === 'view-' + btn.dataset.view);
      });
      window.scrollTo(0, 0);
    });
  });

  resetForm();
  refresh();
})();
