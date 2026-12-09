# STORM SHELTER

A 2D top-down wilderness survival game built with **HTML5 Canvas**, **CSS3**, and **Vanilla JavaScript** — playable on desktop, laptop, Android, and iOS browsers.

## Survival Objective

You are stranded in a dense wilderness as a severe tempest approaches. Before the storm countdown reaches zero:
1. **Gather resources**: Chop trees for **Wood**, mine boulders for **Stone**, harvest bushes for **Leaves**, **Plant Fiber**, and **Wild Berries**, loot **Abandoned Crates**, and collect **Raw Water** from ponds.
2. **Craft essential tools & shelter kits**: Craft **Rope**, a **Wooden Axe**, a **Stone Hammer**, **Repair Tools**, **Wooden Floors**, **Walls**, a **Door**, **Roof Panels**, **Reinforcement Supports**, a **Campfire**, and a **Rain Collector**.
3. **Construct your shelter on high, dry ground**: Avoid low muddy areas near ponds that flood during heavy rainfall. Build an enclosed room with a raised **Wooden Floor**, **Walls**, **Door**, **Roof Panels**, and **Reinforcements**.
4. **Survive the storm**: Stay sheltered, keep warm near your Campfire, eat/drink to maintain Hunger, Thirst, and Energy, dodge falling trees, and repair storm-damaged walls or roofs until the storm clears.

## Controls

### Desktop
- **WASD / Arrow Keys**: Move
- **Shift**: Run (consumes Stamina)
- **E**: Gather / Chop / Mine / Collect Water
- **Space**: Contextual Action (Repair damaged structure, collect Rainwater, gather, or Place structure in Build Mode)
- **B**: Toggle Building Mode
- **R**: Rotate structure preview (in Build Mode)
- **C**: Open Crafting Workbench
- **I**: Open Inventory / Survivor Pack
- **Escape**: Cancel / Close / Pause

### Mobile & Tablet (Portrait & Landscape)
- **Left Virtual Joystick**: Smooth directional movement
- **Right Touch Pad**: `Action` (Repair/Interact), `Gather`, `Run` toggle, plus `Build`, `Craft`, and `Bag` buttons

## Project Structure

```text
storm-shelter/
├── index.html
├── style.css
├── script.js
├── README.md
├── js/
│   ├── config.js        # Difficulty presets, items, recipes, structures
│   ├── world.js         # Procedural terrain, ponds, abandoned sites, nodes
│   ├── inventory.js     # Resource & item stack management
│   ├── crafting.js      # Crafting validation & recipes
│   ├── building.js      # Shelter grid, placement, enclosure & support math
│   ├── player.js        # Movement, collision & resource actions
│   ├── survival.js      # Health, hunger, thirst, energy, stamina & warmth
│   ├── weather.js       # Configurable countdown, wind, rain & lightning
│   ├── stormPhysics.js  # Wind pressure, flooding & falling tree hazards
│   ├── audio.js         # Web Audio API synthesized sound effects & ambience
│   ├── save.js          # localStorage save/load & settings persistence
│   ├── renderer.js      # Optimized HTML5 Canvas 2D renderer
│   └── ui.js            # HUD, modals, and multitouch mobile controls
└── assets/
    ├── images/
    │   ├── logo.svg
    │   └── favicon.svg
    ├── sounds/
    └── sprites/
```

## Running Locally

Open `index.html` directly in any modern browser, or serve the folder over HTTP (e.g. `python -m http.server 8080`).
