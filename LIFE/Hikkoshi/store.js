/* Hikkoshi — データストア（IndexedDB）
 * 写真を含むため localStorage ではなく IndexedDB に保存する。
 *
 * item = {
 *   id, name, category, plan, qty, weight, w, d, h,
 *   location, price, tags: [string], notes,
 *   photos: [Blob(jpeg)],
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

  function newId() {
    return 'it-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  var Store = {
    newId: newId,
    all: function () {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var req = db.transaction(STORE).objectStore(STORE).getAll();
          req.onsuccess = function () {
            resolve(req.result.sort(function (a, b) { return b.updatedAt - a.updatedAt; }));
          };
          req.onerror = function () { reject(req.error); };
        });
      });
    },
    get: function (id) {
      return open().then(function (db) {
        return new Promise(function (resolve, reject) {
          var req = db.transaction(STORE).objectStore(STORE).get(id);
          req.onsuccess = function () { resolve(req.result); };
          req.onerror = function () { reject(req.error); };
        });
      });
    },
    put: function (item) {
      var now = Date.now();
      if (!item.id) item.id = newId();
      if (!item.createdAt) item.createdAt = now;
      item.updatedAt = now;
      return tx('readwrite', function (s) { s.put(item); }).then(function () { return item; });
    },
    remove: function (id) {
      return tx('readwrite', function (s) { s.delete(id); });
    },
    // 写真ごとJSONにまとめる（バックアップ用）
    exportJSON: function () {
      return Store.all().then(function (items) {
        return Promise.all(items.map(function (it) {
          return Promise.all((it.photos || []).map(blobToDataURL)).then(function (ph) {
            var c = Object.assign({}, it);
            c.photos = ph;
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
        })).then(function (ph) { it.photos = ph; return it; });
      })).then(function (items) {
        return Store.all().then(function (cur) {
          var byId = {};
          cur.forEach(function (c) { byId[c.id] = c; });
          return tx('readwrite', function (s) {
            if (mode === 'replace') s.clear();
            items.forEach(function (it) {
              var old = byId[it.id];
              if (mode === 'replace' || !old || (it.updatedAt || 0) >= (old.updatedAt || 0)) s.put(it);
            });
          }).then(function () { return items.length; });
        });
      });
    }
  };

  function blobToDataURL(b) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.readAsDataURL(b);
    });
  }

  // 端末のストレージが勝手に消されにくくする（対応ブラウザのみ）
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  global.Store = Store;
})(window);
