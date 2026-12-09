(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Inventory = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { ITEMS } = Config;

  class Inventory {
    constructor(initialItems = {}) {
      this.items = {};
      this.loadFromMap(initialItems);
    }

    loadFromMap(map) {
      this.items = {};
      if (!map) return;
      for (const [id, count] of Object.entries(map)) {
        if (ITEMS[id] && count > 0) {
          this.items[id] = Math.floor(count);
        }
      }
    }

    getCount(id) {
      return this.items[id] || 0;
    }

    has(id, amount = 1) {
      return this.getCount(id) >= amount;
    }

    hasAll(requirements) {
      if (!requirements) return true;
      for (const [id, qty] of Object.entries(requirements)) {
        if (this.getCount(id) < qty) return false;
      }
      return true;
    }

    add(id, amount = 1) {
      if (!ITEMS[id] || amount <= 0) return false;
      const qty = Math.floor(amount);
      if (!ITEMS[id].stackable) {
        this.items[id] = 1;
      } else {
        this.items[id] = (this.items[id] || 0) + qty;
      }
      return true;
    }

    addBundle(bundle) {
      const gained = [];
      if (!bundle) return gained;
      for (const [id, qty] of Object.entries(bundle)) {
        if (qty > 0 && this.add(id, qty)) {
          gained.push({ id, name: ITEMS[id].name, icon: ITEMS[id].icon, amount: qty });
        }
      }
      return gained;
    }

    remove(id, amount = 1) {
      const qty = Math.floor(amount);
      if (qty <= 0) return true;
      if (this.getCount(id) < qty) return false;
      this.items[id] -= qty;
      if (this.items[id] <= 0) {
        delete this.items[id];
      }
      return true;
    }

    removeAll(requirements) {
      if (!this.hasAll(requirements)) return false;
      for (const [id, qty] of Object.entries(requirements)) {
        this.remove(id, qty);
      }
      return true;
    }

    getEntries(category = null) {
      const list = [];
      for (const [id, count] of Object.entries(this.items)) {
        const def = ITEMS[id];
        if (!def || count <= 0) continue;
        if (category && def.category !== category) continue;
        list.push({ ...def, count });
      }
      return list;
    }

    getTotalCount() {
      let total = 0;
      for (const count of Object.values(this.items)) {
        total += count;
      }
      return total;
    }

    serialize() {
      return { ...this.items };
    }

    restore(data) {
      this.loadFromMap(data || {});
    }
  }

  return Inventory;
}));
