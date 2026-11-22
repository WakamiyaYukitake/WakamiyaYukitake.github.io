/* Hikkoshi — データストア（IndexedDB）
 * 写真を含むため localStorage ではなく IndexedDB に保存する。
 *
 * アプリ側の item.photos は Blob の配列。
 * ただし DB には { type, data: ArrayBuffer } の形で保存する。
 * iPhone(WebKit) では「DBから読んだBlobをもう一度DBに保存」すると
 * 中身が読めなくなる不具合があるため、Blobのままは保存しない。
 *
 * item = {
 *   id, name, category, plan, status, box, qty, weight, w, d, h,
 *   location, price, tags: [string], notes, candidates: [...], ...
 *   photos: [Blob],
 *   createdAt, updatedAt
 * }
 */
(function (global) {
  'use strict';
  var DB_NAME = 'hikkoshi';
  var STORE = 'items';
  var dbp = null;

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          var s = db.createObjectStore(STORE, { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbp;
  }

  function tx(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, mode);
        var result;
        t.oncomplete = function () { resolve(result); };
        t.onerror = function () { reject(t.error); };
        result = fn(t.objectStore(STORE));
      });
    });
  }

  function readAll() {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var req = db.transaction(STORE).objectStore(STORE).getAll();
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
      });
    });
  }

  function newId() {
    return 'it-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function blobToBuffer(b) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsArrayBuffer(b);
    });
  }
  function blobToDataURL(b) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(b);
    });
  }

  // アプリの item → DBに入れる形（写真をArrayBufferに）
  function toRecord(item) {
    return Promise.all((item.photos || []).map(function (p) {
      if (p && p.data instanceof ArrayBuffer) return p;
      if (p instanceof Blob) {
        return blobToBuffer(p).then(function (buf) {
          return { type: p.type || 'image/jpeg', data: buf };
        }, function () { return null; }); // 読めない写真は諦める
      }
      return null;
    })).then(function (ph) {
      var r = Object.assign({}, item);
      r.photos = ph.filter(Boolean);
      return r;
    });
  }
  // DBの形 → アプリの item（写真を毎回新しいBlobに）
  function fromRecord(r) {
    if (!r) return r;
    r.photos = (r.photos || []).map(function (p) {
      if (p instanceof Blob) return p; // 旧形式
      return new Blob([p.data], { type: p.type || 'image/jpeg' });
    });
    return r;
  }
  function needsMigration(r) {
    return (r.photos || []).some(function (p) { return p instanceof Blob; });
  }

  var Store = {
    newId: newId,
    all: function () {
      return readAll().then(function (rs) {
        return rs.map(fromRecord).sort(function (a, b) { return b.updatedAt - a.updatedAt; });
      });
    },
    get: function (id) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var req = db.transaction(STORE).objectStore(STORE).get(id);
          req.onsuccess = function () { resolve(fromRecord(req.result)); };
          req.onerror = function () { reject(req.error); };
        });
      });
    },
    put: function (item) {
      var now = Date.now();
      if (!item.id) item.id = newId();
      if (!item.createdAt) item.createdAt = now;
      item.updatedAt = now;
      return toRecord(item).then(function (rec) {
        return tx('readwrite', function (s) { s.put(rec); });
      }).then(function () { return item; });
    },
    remove: function (id) {
      return tx('readwrite', function (s) { s.delete(id); });
    },
    // 旧形式（Blobのまま保存）のデータを新形式に変換する
    migrate: function () {
      return readAll().then(function (rs) {
        var old = rs.filter(needsMigration);
        if (!old.length) return 0;
        return Promise.all(old.map(toRecord)).then(function (recs) {
          return tx('readwrite', function (s) { recs.forEach(function (r) { s.put(r); }); });
        }).then(function () { return old.length; });
      });
    },
    // 写真ごとJSONにまとめる（バックアップ用）
    exportJSON: function () {
      return Store.all().then(function (items) {
        return Promise.all(items.map(function (it) {
          return Promise.all((it.photos || []).map(function (b) {
            return blobToDataURL(b).catch(function () { return null; });
          })).then(function (ph) {
            var c = Object.assign({}, it);
            c.photos = ph.filter(Boolean);
            return c;
          });
        }));
      }).then(function (items) {
        return JSON.stringify({ app: 'hikkoshi', version: 1, exportedAt: Date.now(), items: items });
      });
    },
    // mode: 'merge'（同じIDは新しい方を残す）| 'replace'（全部入れ替え）
    importJSON: function (text, mode) {
      var data = JSON.parse(text);
      if (!data || data.app !== 'hikkoshi' || !Array.isArray(data.items)) {
        return Promise.reject(new Error('このアプリのバックアップファイルではありません'));
      }
      return Promise.all(data.items.map(function (it) {
        return Promise.all((it.photos || []).map(function (u) {
          return fetch(u).then(function (r) { return r.blob(); });
        })).then(function (ph) { it.photos = ph; return toRecord(it); });
      })).then(function (recs) {
        return readAll().then(function (cur) {
          var byId = {};
          cur.forEach(function (c) { byId[c.id] = c; });
          return tx('readwrite', function (s) {
            if (mode === 'replace') s.clear();
            recs.forEach(function (r) {
              var old = byId[r.id];
              if (mode === 'replace' || !old || (r.updatedAt || 0) >= (old.updatedAt || 0)) s.put(r);
            });
          }).then(function () { return recs.length; });
        });
      });
    }
  };

  // 端末のストレージが勝手に消されにくくする（対応ブラウザのみ）
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  global.Store = Store;
})(window);
