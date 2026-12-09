(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Config = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TILE_SIZE = 48;
  const WORLD_COLS = 64;
  const WORLD_ROWS = 64;
  const WORLD_WIDTH = TILE_SIZE * WORLD_COLS;
  const WORLD_HEIGHT = TILE_SIZE * WORLD_ROWS;

  const TERRAIN = {
    GRASS: 'grass',
    CLEARING: 'clearing',
    MUD: 'mud',
    WATER: 'water',
    SHALLOW: 'shallow',
    HIGHLAND: 'highland'
  };

  const DIFFICULTIES = {
    easy: {
      id: 'easy',
      label: 'Easy',
      description: 'Longer prep time, abundant resources, milder storm.',
      prepSeconds: 240,
      stormSeconds: 90,
      resourceMultiplier: 1.4,
      yieldBonus: 1,
      windMultiplier: 0.65,
      damageMultiplier: 0.6,
      statDrainMultiplier: 0.7,
      hazardRateMultiplier: 0.55,
      startingItems: {
        wood: 8,
        stone: 4,
        rope: 4,
        berries: 3,
        clean_water: 2
      }
    },
    normal: {
      id: 'normal',
      label: 'Normal',
      description: 'Balanced preparation, moderate resources, strong storm.',
      prepSeconds: 180,
      stormSeconds: 105,
      resourceMultiplier: 1.0,
      yieldBonus: 0,
      windMultiplier: 0.85,
      damageMultiplier: 0.85,
      statDrainMultiplier: 0.9,
      hazardRateMultiplier: 0.8,
      startingItems: {
        wood: 4,
        stone: 2,
        rope: 2,
        berries: 2,
        clean_water: 2
      }
    },
    hard: {
      id: 'hard',
      label: 'Hard',
      description: 'Tight countdown, scarce supplies, relentless winds and flooding.',
      prepSeconds: 135,
      stormSeconds: 120,
      resourceMultiplier: 0.78,
      yieldBonus: 0,
      windMultiplier: 1.15,
      damageMultiplier: 1.15,
      statDrainMultiplier: 1.15,
      hazardRateMultiplier: 1.15,
      startingItems: {
        berries: 1,
        clean_water: 1
      }
    }
  };

  const ITEMS = {
    wood: { id: 'wood', name: 'Wood', category: 'resource', icon: '🪵', stackable: true, description: 'Timber chopped from trees or gathered from fallen logs.' },
    stone: { id: 'stone', name: 'Stone', category: 'resource', icon: '🪨', stackable: true, description: 'Dense rock mined from boulders for tools and supports.' },
    leaves: { id: 'leaves', name: 'Leaves', category: 'resource', icon: '🍃', stackable: true, description: 'Thick foliage used for roofing and rainwater collectors.' },
    fiber: { id: 'fiber', name: 'Plant Fiber', category: 'resource', icon: '🌿', stackable: true, description: 'Tough plant strands twisted into rope.' },
    rope: { id: 'rope', name: 'Rope', category: 'material', icon: '🪢', stackable: true, description: 'Sturdy binding essential for walls, roofs, and tools.' },
    berries: { id: 'berries', name: 'Wild Berries', category: 'consumable', icon: '🫐', stackable: true, hungerRestore: 20, thirstRestore: 4, healthRestore: 3, description: 'Edible forest berries. Restores +20 Hunger.' },
    warm_meal: { id: 'warm_meal', name: 'Roasted Berries', category: 'consumable', icon: '🥣', stackable: true, hungerRestore: 42, energyRestore: 18, healthRestore: 10, description: 'Warm campfire food. Restores +42 Hunger, +18 Energy, +10 Health.' },
    raw_water: { id: 'raw_water', name: 'Raw Water', category: 'material', icon: '💧', stackable: true, description: 'Untreated pond water. Purify at a Campfire before drinking.' },
    clean_water: { id: 'clean_water', name: 'Clean Water', category: 'consumable', icon: '🥤', stackable: true, thirstRestore: 36, energyRestore: 6, description: 'Safe drinking water. Restores +36 Thirst.' },

    wooden_axe: { id: 'wooden_axe', name: 'Wooden Axe', category: 'tool', icon: '🪓', stackable: false, description: 'Doubles tree chopping speed and increases wood yield.' },
    stone_hammer: { id: 'stone_hammer', name: 'Stone Hammer', category: 'tool', icon: '🔨', stackable: false, description: 'Mines stone faster and boosts structure repair effectiveness.' },
    repair_tools: { id: 'repair_tools', name: 'Repair Tools', category: 'tool', icon: '🛠️', stackable: true, description: 'Emergency repair kit. Restores heavy durability to damaged structures.' },

    foundation: { id: 'foundation', name: 'Wooden Floor', category: 'structure', buildType: 'foundation', icon: '🟫', stackable: true, description: 'Elevated timber foundation. Protects against mud and floodwater.' },
    wall: { id: 'wall', name: 'Wooden Wall', category: 'structure', buildType: 'wall', icon: '🧱', stackable: true, description: 'Sturdy timber wall that blocks storm winds and rain.' },
    door: { id: 'door', name: 'Wooden Door', category: 'structure', buildType: 'door', icon: '🚪', stackable: true, description: 'Hinged shelter entrance. Opens for you, seals against wind.' },
    roof: { id: 'roof', name: 'Roof Panel', category: 'structure', buildType: 'roof', icon: '🏠', stackable: true, description: 'Overhead panel that keeps rain and falling branches out.' },
    support: { id: 'support', name: 'Reinforcement', category: 'structure', buildType: 'support', icon: '🪵', stackable: true, description: 'Angled timber & stone brace. Reinforces nearby walls and roofs.' },
    campfire: { id: 'campfire', name: 'Campfire', category: 'structure', buildType: 'campfire', icon: '🔥', stackable: true, description: 'Provides warmth inside shelter, restores energy, and purifies water.' },
    collector: { id: 'collector', name: 'Rain Collector', category: 'structure', buildType: 'collector', icon: '🪣', stackable: true, description: 'Captures clean drinking water automatically during rainfall.' }
  };

  const RECIPES = [
    {
      id: 'rope',
      output: 'rope',
      amount: 1,
      category: 'Materials',
      requiresCampfire: false,
      ingredients: { fiber: 2 },
      description: 'Twist plant fibers into strong rope.'
    },
    {
      id: 'wooden_axe',
      output: 'wooden_axe',
      amount: 1,
      category: 'Tools',
      requiresCampfire: false,
      uniqueTool: true,
      ingredients: { wood: 3, rope: 1 },
      description: 'Chops trees much faster and yields extra wood.'
    },
    {
      id: 'stone_hammer',
      output: 'stone_hammer',
      amount: 1,
      category: 'Tools',
      requiresCampfire: false,
      uniqueTool: true,
      ingredients: { wood: 2, stone: 3, rope: 1 },
      description: 'Mines rocks faster and strengthens structure repairs.'
    },
    {
      id: 'repair_tools',
      output: 'repair_tools',
      amount: 2,
      category: 'Tools',
      requiresCampfire: false,
      ingredients: { wood: 2, stone: 2, rope: 1 },
      description: 'Craft 2 Repair Kits for fixing storm-damaged shelter pieces.'
    },
    {
      id: 'foundation',
      output: 'foundation',
      amount: 1,
      category: 'Shelter',
      requiresCampfire: false,
      ingredients: { wood: 2 },
      description: 'Raised wooden floor that prevents floodwater damage.'
    },
    {
      id: 'wall',
      output: 'wall',
      amount: 1,
      category: 'Shelter',
      requiresCampfire: false,
      ingredients: { wood: 2, rope: 1 },
      description: 'Solid timber wall blocking wind gusts and rain.'
    },
    {
      id: 'door',
      output: 'door',
      amount: 1,
      category: 'Shelter',
      requiresCampfire: false,
      ingredients: { wood: 3, rope: 1 },
      description: 'Rotatable shelter doorway you can open and shut.'
    },
    {
      id: 'roof',
      output: 'roof',
      amount: 1,
      category: 'Shelter',
      requiresCampfire: false,
      ingredients: { wood: 2, leaves: 2, rope: 1 },
      description: 'Layered timber & leaf roof panel blocking overhead rain.'
    },
    {
      id: 'support',
      output: 'support',
      amount: 1,
      category: 'Shelter',
      requiresCampfire: false,
      ingredients: { wood: 2, stone: 2, rope: 1 },
      description: 'Heavy brace boosting nearby walls & roofs against extreme wind.'
    },
    {
      id: 'campfire',
      output: 'campfire',
      amount: 1,
      category: 'Stations',
      requiresCampfire: false,
      ingredients: { wood: 3, stone: 3 },
      description: 'Warmth source that dries rain chill and purifies pond water.'
    },
    {
      id: 'collector',
      output: 'collector',
      amount: 1,
      category: 'Stations',
      requiresCampfire: false,
      ingredients: { wood: 3, leaves: 3, rope: 1 },
      description: 'Passively fills with Clean Water once rain starts.'
    },
    {
      id: 'clean_water',
      output: 'clean_water',
      amount: 1,
      category: 'Supplies',
      requiresCampfire: true,
      ingredients: { raw_water: 1 },
      description: 'Boil pond water at a Campfire to make it safe to drink.'
    },
    {
      id: 'warm_meal',
      output: 'warm_meal',
      amount: 1,
      category: 'Supplies',
      requiresCampfire: true,
      ingredients: { berries: 2 },
      description: 'Cook berries over a Campfire for extra Hunger and Energy.'
    }
  ];

  const STRUCTURES = {
    foundation: {
      id: 'foundation',
      name: 'Wooden Floor',
      layer: 'floor',
      maxHp: 130,
      stormResistance: 0.85,
      floodResistance: 0.9,
      blocksMovement: false,
      rotatable: false,
      repairCost: { wood: 1 }
    },
    wall: {
      id: 'wall',
      name: 'Wooden Wall',
      layer: 'structure',
      maxHp: 150,
      stormResistance: 0.76,
      floodResistance: 0.45,
      blocksMovement: true,
      rotatable: true,
      repairCost: { wood: 1 }
    },
    door: {
      id: 'door',
      name: 'Wooden Door',
      layer: 'structure',
      maxHp: 130,
      stormResistance: 0.70,
      floodResistance: 0.4,
      blocksMovement: false, // toggleable/passable by player
      rotatable: true,
      repairCost: { wood: 1 }
    },
    roof: {
      id: 'roof',
      name: 'Roof Panel',
      layer: 'roof',
      maxHp: 135,
      stormResistance: 0.74,
      floodResistance: 1.0,
      blocksMovement: false,
      rotatable: true,
      repairCost: { wood: 1, leaves: 1 }
    },
    support: {
      id: 'support',
      name: 'Reinforcement',
      layer: 'structure',
      maxHp: 190,
      stormResistance: 0.95,
      floodResistance: 0.75,
      blocksMovement: false, // player can squeeze past braces inside shelter
      rotatable: true,
      repairCost: { wood: 1, stone: 1 }
    },
    campfire: {
      id: 'campfire',
      name: 'Campfire',
      layer: 'structure',
      maxHp: 90,
      stormResistance: 0.45,
      floodResistance: 0.2,
      blocksMovement: true,
      rotatable: false,
      repairCost: { wood: 1 }
    },
    collector: {
      id: 'collector',
      name: 'Rain Collector',
      layer: 'structure',
      maxHp: 100,
      stormResistance: 0.6,
      floodResistance: 0.8,
      blocksMovement: true,
      rotatable: false,
      repairCost: { wood: 1, leaves: 1 }
    }
  };

  return {
    TILE_SIZE,
    WORLD_COLS,
    WORLD_ROWS,
    WORLD_WIDTH,
    WORLD_HEIGHT,
    TERRAIN,
    DIFFICULTIES,
    ITEMS,
    RECIPES,
    STRUCTURES
  };
}));
