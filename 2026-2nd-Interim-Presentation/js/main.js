/* 環境計画研究室 第2回中間発表 紹介ページ */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- 設定 ---------- */
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbw-8W-Yu6xNvN8vAczQj_OSRt4pmYwyhgnhNE5ReduQCkvjqaDPLRkFOwKEf5zbgzru/exec';
  var OUTBOX_KEY = 'plateau-sph-feedback-outbox-v1';
  var LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  if (LOCAL) { // 動作確認用：ローカルでのみ送信先を差し替えられる
    var ov = new URLSearchParams(location.search).get('endpoint');
    if (ov) ENDPOINT = ov;
  }
  // 受信用アドレスはHTMLに直接書かず，実行時に組み立てる（収集ボット対策）
  function rcpt() { return ['bb54125213', 'ms.nagasaki-u.ac.jp'].join('@'); }

  var reduceMotion = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- タブ（スクロール連動） ---------- */
  var tabs = $$('.tab');
  var sections = $$('[data-nav]');
  function setCurrent(id) {
    tabs.forEach(function (t) {
      var on = t.getAttribute('href') === '#' + id;
      if (on) { t.setAttribute('aria-current', 'true'); } else { t.removeAttribute('aria-current'); }
    });
    var cur = $('.tab[aria-current="true"]');
    var box = $('#tabs');
    if (cur && box && box.scrollWidth > box.clientWidth) {
      var left = cur.offsetLeft - (box.clientWidth - cur.offsetWidth) / 2;
      box.scrollTo({ left: left, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }
  if ('IntersectionObserver' in window) {
    var visible = {};
    var spy = new IntersectionObserver(function (es) {
      es.forEach(function (e) { visible[e.target.id] = e.isIntersecting ? e.intersectionRatio : 0; });
      var best = null, bestV = 0;
      sections.forEach(function (s) {
        var v = visible[s.id] || 0;
        if (v > bestV) { bestV = v; best = s.id; }
      });
      if (best) setCurrent(best);
    }, { rootMargin: '-90px 0px -45% 0px', threshold: [0, .05, .15, .3, .6, 1] });
    sections.forEach(function (s) { spy.observe(s); });
  }
  setCurrent('top');

  /* ---------- 先頭へ戻る ---------- */
  var totop = $('#totop');
  if (totop) {
    var onScroll = function () { totop.classList.toggle('show', window.scrollY > 900); };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    totop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  }

  /* ---------- 閉じた<details>内へのリンクを開く ---------- */
  function openForHash() {
    if (!location.hash) return;
    var el = null;
    try { el = document.getElementById(decodeURIComponent(location.hash.slice(1))); } catch (e) { /* noop */ }
    if (!el) return;
    var p = el.closest && el.closest('details');
    while (p) { p.open = true; p = p.parentElement && p.parentElement.closest('details'); }
    if (el) el.scrollIntoView();
  }
  window.addEventListener('hashchange', openForHash);
  openForHash();

  /* ---------- 短い動画：画面に入ったら自動再生（消音・ループ） ---------- */
  var autos = $$('video[data-autoplay]');
  if (autos.length && 'IntersectionObserver' in window && !reduceMotion) {
    var vo = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting && e.intersectionRatio >= .5) {
          if (v.dataset.userPaused === '1') return;
          var p = v.play(); if (p && p.catch) p.catch(function () { /* 自動再生不可は無視 */ });
        } else {
          v.pause();
        }
      });
    }, { threshold: [0, .5] });
    autos.forEach(function (v) {
      v.preload = 'metadata';
      v.addEventListener('pause', function () {
        // 利用者が操作して止めた場合のみ，自動再開しない
        if (document.activeElement === v || v.matches(':hover')) v.dataset.userPaused = '1';
      });
      v.addEventListener('play', function () { v.dataset.userPaused = '0'; });
      vo.observe(v);
    });
  }
  // それ以外の動画は，同時に複数再生しない
  $$('figure video').forEach(function (v) {
    v.addEventListener('play', function () {
      $$('figure video').forEach(function (o) { if (o !== v && !o.paused && !o.hasAttribute('data-autoplay')) o.pause(); });
    });
  });

  /* ---------- 動画一覧：ダイアログで再生 ---------- */
  var dlg = $('#player'), pv = $('#player-video'), pt = $('#player-title'), pc = $('#player-close');
  function closePlayer() {
    if (!dlg) return;
    pv.pause(); pv.removeAttribute('src'); pv.removeAttribute('poster'); pv.load();
    if (dlg.open && dlg.close) dlg.close();
  }
  $$('.vcard').forEach(function (b) {
    b.addEventListener('click', function () {
      var src = b.dataset.src;
      if (!dlg || typeof dlg.showModal !== 'function') { window.open(src, '_blank', 'noopener'); return; }
      pv.loop = b.dataset.loop === '1';
      pv.poster = b.dataset.poster || '';
      pv.src = src;
      pt.textContent = b.dataset.title || '';
      dlg.showModal();
      var p = pv.play(); if (p && p.catch) p.catch(function () { /* 操作で再生 */ });
    });
  });
  if (dlg) {
    pc.addEventListener('click', closePlayer);
    dlg.addEventListener('click', function (e) { if (e.target === dlg) closePlayer(); });
    dlg.addEventListener('close', function () { pv.pause(); pv.removeAttribute('src'); pv.load(); });
  }

  /* ---------- フォーム ---------- */
  var form = $('#fbform');
  if (!form) return;

  var elMsg = $('#fb-msg'), elLen = $('#fb-len'), elStatus = $('#fb-status'),
      elSubmit = $('#fb-submit'), elFallback = $('#fb-fallback'),
      elRetry = $('#fb-retry'), elMailto = $('#fb-mailto'), elCopy = $('#fb-copy'), elBox = $('#fb-copybox');

  elMsg.addEventListener('input', function () { elLen.textContent = String(elMsg.value.length); });

  function say(kind, text) {
    elStatus.className = 'status show' + (kind ? ' ' + kind : '');
    elStatus.textContent = text;
  }

  function uid() {
    var a = new Uint8Array(8);
    (window.crypto || window.msCrypto).getRandomValues(a);
    var s = '';
    for (var i = 0; i < a.length; i++) s += ('0' + a[i].toString(16)).slice(-2);
    return Date.now().toString(36) + '-' + s;
  }

  function loadBox() {
    try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]') || []; } catch (e) { return []; }
  }
  function saveBox(list) {
    try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(list)); } catch (e) { /* 保存不可でも送信は続行 */ }
  }
  function boxAdd(item) { var l = loadBox().filter(function (x) { return x.id !== item.id; }); l.push(item); saveBox(l); }
  function boxRemove(id) { saveBox(loadBox().filter(function (x) { return x.id !== id; })); }

  // 1) fetch（no-cors，text/plain の単純リクエスト）
  function postFetch(item) {
    return fetch(ENDPOINT, {
      method: 'POST', mode: 'no-cors', cache: 'no-store', redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(item)
    });
  }
  // 2) 予備経路：非表示フォームを隠しiframeへPOST（受信側は同じ受付IDで重複を除く）
  function postIframe(item) {
    try {
      var name = 'fbframe-' + item.id;
      var ifr = document.createElement('iframe');
      ifr.name = name; ifr.style.display = 'none'; ifr.setAttribute('aria-hidden', 'true');
      var f = document.createElement('form');
      f.method = 'POST'; f.action = ENDPOINT; f.target = name; f.style.display = 'none';
      var inp = document.createElement('input');
      inp.type = 'hidden'; inp.name = 'payload'; inp.value = JSON.stringify(item);
      f.appendChild(inp);
      document.body.appendChild(ifr); document.body.appendChild(f);
      f.submit();
      setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); if (ifr.parentNode) ifr.parentNode.removeChild(ifr); }, 60000);
    } catch (e) { /* noop */ }
  }

  // 受信確認：JSONP（応答を読めない no-cors POST の代わりに，受付IDが記録されたかを問い合わせる）
  var jsonpSeq = 0;
  function confirmReceipt(id, timeoutMs) {
    return new Promise(function (resolve) {
      var cb = '__fbcb' + (++jsonpSeq) + '_' + Date.now();
      var s = document.createElement('script');
      var done = false;
      function finish(v) {
        if (done) return; done = true;
        try { delete window[cb]; } catch (e) { window[cb] = undefined; }
        if (s.parentNode) s.parentNode.removeChild(s);
        resolve(v);
      }
      window[cb] = function (res) { finish(!!(res && res.ok && res.found)); };
      s.onerror = function () { finish(false); };
      s.async = true;
      s.src = ENDPOINT + (ENDPOINT.indexOf('?') < 0 ? '?' : '&') +
        'action=confirm&id=' + encodeURIComponent(id) + '&callback=' + cb + '&_=' + Date.now();
      document.head.appendChild(s);
      setTimeout(function () { finish(false); }, timeoutMs || 8000);
    });
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // 送信→確認．成功すると true
  async function deliver(item, onProgress) {
    var waits = [1500, 3000, 6000, 10000];
    try { await postFetch(item); } catch (e) { /* 通信失敗．予備経路へ */ postIframe(item); }
    for (var i = 0; i < waits.length; i++) {
      await sleep(waits[i]);
      if (await confirmReceipt(item.id, 9000)) return true;
      if (i === 1) postIframe(item);            // 途中で未確認なら予備経路でも送る
      if (onProgress) onProgress(i + 1);
    }
    return false;
  }

  function composeText(item) {
    return '【' + item.kind + '】\n' +
      '名前：' + (item.name || '（未記入）') + '\n' +
      'メール：' + (item.email || '（未記入）') + '\n' +
      '受付番号：' + item.id + '\n\n' + item.message;
  }
  function showFallback(item) {
    var subject = 'PLATEAUと粒子法の発表ページへの' + item.kind;
    var body = composeText(item);
    // mailto は長文で失敗しうるため，本文は上限を設ける（全文はコピーでも渡せる）
    var short = body.length > 1500 ? body.slice(0, 1500) + '\n…（長いため省略．全文は別途送付）' : body;
    elMailto.href = 'mailto:' + rcpt() + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(short);
    elBox.value = '宛先：' + rcpt() + '\n\n' + body;
    elBox.style.display = 'none';
    elFallback.classList.add('show');
    elFallback.dataset.id = item.id;
  }
  function hideFallback() { elFallback.classList.remove('show'); delete elFallback.dataset.id; }

  var busy = false;
  function lock(on) {
    busy = on; elSubmit.disabled = on; elRetry.disabled = on;
    elSubmit.textContent = on ? '送信中…' : '送信する';
  }

  form.addEventListener('submit', async function (ev) {
    ev.preventDefault();
    if (busy) return;
    var fd = new FormData(form);
    if (fd.get('website')) { say('ok', '送信が完了した．'); form.reset(); return; } // ボット：何もしない
    var msg = String(fd.get('message') || '').trim();
    var email = String(fd.get('email') || '').trim();
    if (!msg) { say('ng', '内容を入力してほしい．'); elMsg.focus(); return; }
    if (msg.length > 3000) { say('ng', '内容は3000字以内にしてほしい．'); elMsg.focus(); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say('ng', 'メールアドレスの形式を確認してほしい．'); $('#fb-email').focus(); return; }

    var item = {
      id: uid(),
      kind: String(fd.get('kind') || '質問'),
      name: String(fd.get('name') || '').trim().slice(0, 100),
      email: email.slice(0, 200),
      message: msg,
      page: location.origin + location.pathname,
      sent: new Date().toISOString()
    };
    boxAdd(item);           // 先に端末へ保存（通信が失敗しても失われない）
    hideFallback();
    lock(true);
    say('', '送信している．そのままお待ちください…');
    var ok = false;
    try { ok = await deliver(item, function (n) { say('', '送信を確認している…（' + n + '回目）'); }); } catch (e) { ok = false; }
    lock(false);
    if (ok) {
      boxRemove(item.id);
      form.reset(); elLen.textContent = '0';
      say('ok', '送信が完了した．ご意見をありがとうございます．受付番号：' + item.id);
    } else {
      say('ng', '送信を確認できなかった．');
      showFallback(item);
    }
  });

  elRetry.addEventListener('click', async function () {
    if (busy) return;
    var id = elFallback.dataset.id;
    var item = loadBox().filter(function (x) { return x.id === id; })[0];
    if (!item) { hideFallback(); return; }
    lock(true); say('', '再送している．そのままお待ちください…');
    var ok = false;
    try { ok = await deliver(item); } catch (e) { ok = false; }
    lock(false);
    if (ok) {
      boxRemove(item.id); hideFallback();
      form.reset(); elLen.textContent = '0';
      say('ok', '送信が完了した．ご意見をありがとうございます．受付番号：' + item.id);
    } else {
      say('ng', 'まだ送信を確認できない．メールで送るか，内容をコピーして別の方法で送ってほしい．');
    }
  });

  elCopy.addEventListener('click', function () {
    var text = elBox.value;
    var done = function () { say('ok', '内容をコピーした．メールなどに貼り付けて送ってほしい．'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { legacyCopy(); });
    } else { legacyCopy(); }
    function legacyCopy() {
      elBox.style.display = 'block'; elBox.select();
      try { document.execCommand('copy'); done(); } catch (e) { say('ng', '下の欄の内容を選択してコピーしてほしい．'); }
    }
  });

  // 次回以降に開いたとき，未確認の送信を自動で再送する
  (async function resendPending() {
    var list = loadBox();
    if (!list.length) return;
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      try {
        if (await confirmReceipt(item.id, 8000)) { boxRemove(item.id); continue; }
        if (await deliver(item)) boxRemove(item.id);
      } catch (e) { /* 次回に回す */ }
    }
    var rest = loadBox();
    if (rest.length) {
      say('ng', '前回送信できなかった内容が' + rest.length + '件残っている．');
      showFallback(rest[rest.length - 1]);
    } else if (list.length) {
      say('ok', '前回送信できなかった内容を，今回送信した．');
    }
  })();
})();
