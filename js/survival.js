(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./config'));
  } else {
    root.StormShelter = root.StormShelter || {};
    root.StormShelter.Survival = factory(root.StormShelter.Config);
  }
}(typeof self !== 'undefined' ? self : this, function (Config) {
  'use strict';

  const { ITEMS, DIFFICULTIES } = Config;

  class SurvivalSystem {
    constructor(difficultyId = 'hard') {
      this.difficulty = DIFFICULTIES[difficultyId] || DIFFICULTIES.hard;
      this.health = 100;
      this.hunger = 95;
      this.thirst = 95;
      this.energy = 100;
      this.stamina = 100;
      this.wetness = 0; // 0..100
      this.warmth = 75; // 0..100
      this.dead = false;
      this.causeOfDeath = '';
    }

    clamp(val, min = 0, max = 100) {
      return Math.max(min, Math.min(max, val));
    }

    spendEnergy(amount) {
      this.energy = this.clamp(this.energy - amount);
    }

    applyDirectDamage(amount, cause) {
      if (this.dead || amount <= 0) return;
      this.health = this.clamp(this.health - amount);
      if (this.health <= 0) {
        this.dead = true;
        this.causeOfDeath = cause || 'Succumbed to the storm';
      }
    }

    consumeItem(itemId, inventory) {
      const def = ITEMS[itemId];
      if (!def || def.category !== 'consumable') {
        return { ok: false, message: 'Cannot consume that item.' };
      }
      if (!inventory.has(itemId, 1)) {
        return { ok: false, message: `No ${def.name} left.` };
      }
      inventory.remove(itemId, 1);
      if (def.hungerRestore) this.hunger = this.clamp(this.hunger + def.hungerRestore);
      if (def.thirstRestore) this.thirst = this.clamp(this.thirst + def.thirstRestore);
      if (def.energyRestore) this.energy = this.clamp(this.energy + def.energyRestore);
      if (def.healthRestore) this.health = this.clamp(this.health + def.healthRestore);

      return {
        ok: true,
        message: `Used ${def.name}.`,
        item: def
      };
    }

    update(dt, player, shelter, nearCampfire, weather, floodLevel) {
      if (this.dead) return;
      const mult = this.difficulty.statDrainMultiplier;

      // 1. Stamina
      if (player.isRunning) {
        this.stamina = this.clamp(this.stamina - 16 * dt);
        this.energy = this.clamp(this.energy - 1.1 * mult * dt);
      } else {
        const stamRegen = (this.energy > 30 ? 15 : 8) * (shelter.enclosed ? 1.25 : 1);
        this.stamina = this.clamp(this.stamina + stamRegen * dt);
      }

      // 2. Hunger & Thirst
      const moveFactor = player.isRunning ? 1.35 : (player.isMoving ? 1.1 : 0.85);
      this.hunger = this.clamp(this.hunger - 0.32 * mult * moveFactor * dt);
      this.thirst = this.clamp(this.thirst - 0.42 * mult * moveFactor * dt);

      // 3. Wetness & Warmth
      const exposedRain = weather.rainIntensity * (1 - shelter.rainProtection);
      if (exposedRain > 0.08) {
        this.wetness = this.clamp(this.wetness + exposedRain * 18 * dt);
      } else {
        const dryRate = nearCampfire ? 16 : (shelter.enclosed ? 6 : 2);
        this.wetness = this.clamp(this.wetness - dryRate * dt);
      }

      let targetWarmth = 78;
      if (weather.rainIntensity > 0.1) {
        targetWarmth -= weather.rainIntensity * 45 * (1 - shelter.windProtection * 0.75);
      }
      targetWarmth -= (this.wetness / 100) * 30;
      if (nearCampfire) targetWarmth += 45;
      else if (shelter.enclosed && shelter.hasRoof) targetWarmth += 16;
      targetWarmth = this.clamp(targetWarmth);
      this.warmth += (targetWarmth - this.warmth) * Math.min(1, dt * 0.7);

      // 4. Energy
      if (shelter.enclosed && shelter.hasRoof && !player.isMoving) {
        const restGain = nearCampfire ? 4.0 : 2.1;
        this.energy = this.clamp(this.energy + restGain * dt);
      } else {
        const coldDrain = this.warmth < 35 ? 0.55 : 0.18;
        this.energy = this.clamp(this.energy - coldDrain * mult * dt);
      }

      // 5. Health effects
      let hpDelta = 0;
      let deathReason = '';

      if (this.hunger <= 0) {
        hpDelta -= 2.4 * mult * dt;
        deathReason = 'Starvation';
      }
      if (this.thirst <= 0) {
        hpDelta -= 3.0 * mult * dt;
        deathReason = 'Dehydration';
      }

      // Severe storm exposure damage
      const effectiveExposed = nearCampfire && shelter.enclosed ? exposedRain * 0.5 : exposedRain;
      if (weather.isStormActive && effectiveExposed > 0.35) {
        const exposureDmg = effectiveExposed * (1.6 + weather.stormIntensity * 3.4) * mult * dt;
        hpDelta -= exposureDmg;
        if (!deathReason) deathReason = 'Storm Exposure & Hypothermia';
      } else if (this.warmth < 22) {
        hpDelta -= (22 - this.warmth) * 0.14 * mult * dt;
        if (!deathReason) deathReason = 'Hypothermia';
      }

      // Standing in floodwater without elevated floor
      if (floodLevel > 0.35 && !shelter.hasFloor) {
        hpDelta -= floodLevel * 2.2 * mult * dt;
        if (!deathReason) deathReason = 'Flooding & Cold';
      }

      // Gentle recovery when safe, warm, fed, and sheltered
      if (
        hpDelta >= 0 &&
        shelter.enclosed &&
        shelter.hasRoof &&
        this.hunger > 35 &&
        this.thirst > 35 &&
        this.warmth > 50
      ) {
        hpDelta += (nearCampfire ? 1.5 : 0.65) * dt;
      }

      if (hpDelta < 0) {
        this.applyDirectDamage(-hpDelta, deathReason);
      } else if (hpDelta > 0) {
        this.health = this.clamp(this.health + hpDelta);
      }
    }

    serialize() {
      return {
        health: this.health,
        hunger: this.hunger,
        thirst: this.thirst,
        energy: this.energy,
        stamina: this.stamina,
        wetness: this.wetness,
        warmth: this.warmth,
        dead: this.dead,
        causeOfDeath: this.causeOfDeath
      };
    }

    restore(data) {
      if (!data) return;
      for (const k of ['health', 'hunger', 'thirst', 'energy', 'stamina', 'wetness', 'warmth']) {
        if (typeof data[k] === 'number') this[k] = data[k];
      }
      this.dead = !!data.dead;
      this.causeOfDeath = data.causeOfDeath || '';
    }
  }

  return SurvivalSystem;
}));
