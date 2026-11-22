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
    }
  };

  // 端末のストレージが勝手に消されにくくする（対応ブラウザのみ）
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist();

  global.Store = Store;
})(window);
