(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Crafting = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { RECIPES, ITEMS } = Config;

  class CraftingSystem {
    constructor(inventory) {
      this.inventory = inventory;
    }

    getRecipes() {
      return RECIPES;
    }

    canCraft(recipeId, nearCampfire = false) {
      const recipe = RECIPES.find(r => r.id === recipeId);
      if (!recipe) {
        return { ok: false, reason: 'Unknown recipe.' };
      }
      if (recipe.uniqueTool && this.inventory.has(recipe.output, 1)) {
        return { ok: false, reason: 'Already crafted.' };
      }
      if (recipe.requiresCampfire && !nearCampfire) {
        return { ok: false, reason: 'Requires a Campfire nearby.' };
      }
      if (!this.inventory.hasAll(recipe.ingredients)) {
        return { ok: false, reason: 'Insufficient materials.' };
      }
      return { ok: true, reason: 'Ready to craft.' };
    }

    craft(recipeId, nearCampfire = false) {
      const check = this.canCraft(recipeId, nearCampfire);
      const recipe = RECIPES.find(r => r.id === recipeId);
      if (!check.ok || !recipe) {
        return { ok: false, message: check.reason, recipe: recipe || null };
      }

      if (!this.inventory.removeAll(recipe.ingredients)) {
        return { ok: false, message: 'Failed to consume ingredients.', recipe };
      }

      this.inventory.add(recipe.output, recipe.amount);
      const itemDef = ITEMS[recipe.output];
      return {
        ok: true,
        message: `Crafted ${recipe.amount}x ${itemDef ? itemDef.name : recipe.output}!`,
        recipe,
        outputItem: itemDef
      };
    }

    getRecipeStatusList(nearCampfire = false) {
      return RECIPES.map(recipe => {
        const outputItem = ITEMS[recipe.output];
        const status = this.canCraft(recipe.id, nearCampfire);
        const ingredientList = Object.entries(recipe.ingredients).map(([id, needed]) => ({
          id,
          name: ITEMS[id] ? ITEMS[id].name : id,
          icon: ITEMS[id] ? ITEMS[id].icon : '',
          needed,
          owned: this.inventory.getCount(id)
        }));
        return {
          ...recipe,
          outputName: outputItem ? outputItem.name : recipe.output,
          outputIcon: outputItem ? outputItem.icon : '',
          ownedCount: this.inventory.getCount(recipe.output),
          canCraft: status.ok,
          reason: status.reason,
          ingredientList
        };
      });
    }
  }

  return CraftingSystem;
}));
