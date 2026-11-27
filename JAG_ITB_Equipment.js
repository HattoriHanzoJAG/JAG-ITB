//=============================================================================
// JAG_ITB_Equipment.js
//=============================================================================
/*:
 * @plugindesc Equipment mechanics for JAG-ITB.
 *
 * Implements equipment adapters, main/secondary equipment slots,
 * equipment-dependent skills and equipment requirements.
 *
 * Requires:
 * - HIME Equip Slots Core
 *
 * This plugin does not modify the equipment interface.
 *
 * @author JG
 * 
 * @param Hand Item Weapon ID
 * @type number
 * @min 1
 * @default 1
 *
 * @help
 * ============================================================================
 * OVERVIEW
 * ============================================================================
 *
 * This plugin provides the mechanics foundation for the JAG-ITB
 * equipment system.
 *
 * Equipment can grant access to skills through RPG Maker's
 * Add Skill equipment trait.
 *
 * An equipment-granted skill is available only if the actor
 * has actually learned that skill.
 * 
 * ============================================================================
 * EQUIPMENT ADAPTER
 * ============================================================================
 *
 * The configured Hand Item weapon is a placeholder.
 * The actual item represented by the placeholder is stored separately for
 * each actor and equipment slot.
 *
 * The adapter must have the appropriate HIME equip type notetags.
 * 
 * ============================================================================
 * NOTETAGS
 * ============================================================================
 *
 * Weapons and armors:
 *
 *   <Equip Initiative: x>
 *
 * Skills:
 *
 *   <Required Equipment: Weapon_Right>
 *
 * The Required Equipment value can be an equipment type name or numeric ID.
 *
 */

(function() {

    "use strict";

    var parameters = PluginManager.parameters("JAG_ITB_Equipment");
    var HAND_ITEM_WEAPON_ID = Number(parameters["Hand Item Weapon ID"] || 1);
    var ITB_EquipmentSlotLayout = [
        { slotId: 7, col: 0, row: 0 }, // Belt
        { slotId: 5, col: 1, row: 0 }, // Head
        { slotId: 8, col: 2, row: 0 }, // Accessory
        { slotId: 2, col: 0, row: 1 }, // Arm 1
        { slotId: 6, col: 1, row: 1 }, // Body
        { slotId: 3, col: 2, row: 1 }, // Arm 2
        { slotId: 0, col: 0, row: 2 }, // Hand 1
        { slotId: 4, col: 1, row: 2 }, // Legs
        { slotId: 1, col: 2, row: 2 }  // Hand 2
    ];

    var DEBUG_EQUIPMENT = false;

    //==========================================================================
    // Helpers
    //==========================================================================

    function handItemAdapter() {
        return $dataWeapons[HAND_ITEM_WEAPON_ID];
    }

    function isHandItemAdapter(item) {
        return !!item && item === handItemAdapter();
    }

    function itemDatabaseData(item) {
        if (!item) return null;
        if ($dataItems[item.id] === item) return {kind: "item", id: item.id};
        if ($dataWeapons[item.id] === item) return {kind: "weapon", id: item.id};
        if ($dataArmors[item.id] === item) return {kind: "armor", id: item.id};
        return null;
    }

    function resolveDatabaseItem(data) {
        if (!data) return null;
        switch (data.kind) {
            case "item":
                return $dataItems[data.id];
            case "weapon":
                return $dataWeapons[data.id];
            case "armor":
                return $dataArmors[data.id];
        }
        return null;
    }

    function equipmentSlotType(actor, slotId) {
        if (!actor || !actor.equipSlotList) return 0;
        var slot = actor.equipSlotList()[slotId];
        return slot ? slot.etypeId() : 0;
    }

    function equipmentSlotName(etypeId) {
        if (!$dataSystem || !$dataSystem.equipTypes) return null;
        return $dataSystem.equipTypes[etypeId] || null;
    }

    function equipmentTypeId(value) {
        if (value === undefined || value === null) return 0;
        var text = String(value).trim();
        if (/^\d+$/.test(text)) return Number(text);
        var types = $dataSystem.equipTypes || [];
        for (var i = 1; i < types.length; i++) {
            if (String(types[i]).toLowerCase() === text.toLowerCase()) return i;
        }
        return 0;
    }

    //==========================================================================
    // DataManager
    //==========================================================================

    //--------------------------------------------------------------------------
    // Database Loading
    //--------------------------------------------------------------------------
    
    var Equipment_DM_isDatabaseLoaded = DataManager.isDatabaseLoaded;
    DataManager.isDatabaseLoaded = function() {
        if (!Equipment_DM_isDatabaseLoaded.call(this)) return false;
        if (!this._itbEquipmentNotetagsLoaded) {
            this.processEquipInitiativeNotetags($dataWeapons);
            this.processEquipInitiativeNotetags($dataArmors);
            this.processRequiredEquipmentNotetags($dataSkills);
            this._itbEquipmentNotetagsLoaded = true;
        }
        return true;
    };

    //-------------------------------------------------------------------------
    // Equip Initiative
    //-------------------------------------------------------------------------

    DataManager.processEquipInitiativeNotetags = function(group) {
        var regex = /<Equip Initiative:\s*(\d+)>/i;
        for (var n = 1; n < group.length; n++) {
            var obj = group[n];
            if (!obj) continue;
            obj.equipInitiative = 0;
            var match = obj.note.match(regex);
            if (match) obj.equipInitiative = Number(match[1]);
        }
    };

    DataManager.itbEquipInitiative = function(item) {
        if (!item) return 0;
        return item.equipInitiative || 0;
    };

    //-------------------------------------------------------------------------
    // Required Equipment
    //-------------------------------------------------------------------------

    DataManager.processRequiredEquipmentNotetags = function(group) {
        var regex = /<Required Equipment:\s*(.+?)>/i;
        for (var n = 1; n < group.length; n++) {
            var obj = group[n];
            if (!obj) continue;
            obj.requiredEquipmentTypeId = 0;
            var match = obj.note.match(regex);
            if (match) obj.requiredEquipmentTypeId = equipmentTypeId(match[1]);
        }
    };

    //-------------------------------------------------------------------------
    // Main / Secondary Equipment Slots
    //-------------------------------------------------------------------------
    
    /*
     * Equipment slot pairs are identified by equipment type IDs.
     *
     * Weapon_Right = 1
     * Weapon_Left  = 2
     * Arm_Right    = 7
     * Arm_Left     = 8
     *
     * The first slot in each pair is the default main slot.
     */

    DataManager.itbEquipmentSlotPairs = function() {
        return [
            {id: "weapon", slotTypes: [1, 2]},
            {id: "arm", slotTypes: [7, 8]}
        ];
    };

    //==========================================================================
    // Game_Actor
    //==========================================================================

    //--------------------------------------------------------------------------
    // Initialization
    //--------------------------------------------------------------------------
    
    var Equipment_GA_initMembers = Game_Actor.prototype.initMembers;
    Game_Actor.prototype.initMembers = function() {
        Equipment_GA_initMembers.call(this);
        this._itbEquipmentItems = {};
        this._itbMainEquipmentSlots = {};
    };
    
    //--------------------------------------------------------------------------
    // Equipment slots
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbEquipmentSlots = function() {
        var slotTypes = this.equipSlots();
        var equips = this.equips();
        var result = [];
        for (var i = 0; i < slotTypes.length; i++) {
            result.push({slotId: i, etypeId: slotTypes[i], item: equips[i] || null});
        }
        return result;
    };

    Game_Actor.prototype.itbFindEquipmentPair = function(pairId) {
        var pairs = DataManager.itbEquipmentSlotPairs();
        for (var i = 0; i < pairs.length; i++) {
            if (pairs[i].id === pairId) return pairs[i];
        }
        return null;
    };

    Game_Actor.prototype.itbSlotsInEquipmentPair = function(pairId) {
        var pair = this.itbFindEquipmentPair(pairId);
        if (!pair) return [];
        var result = [];
        for (var slotId = 0; slotId < this.equipSlotList().length; slotId++) {
            var etypeId = equipmentSlotType(this, slotId);
            if (pair.slotTypes.indexOf(etypeId) >= 0) result.push(slotId);
        }
        return result;
    };

    Game_Actor.prototype.itbMainEquipmentSlot = function(pairId) {
        if (!this._itbMainEquipmentSlots) this._itbMainEquipmentSlots = {};
        var slots = this.itbSlotsInEquipmentPair(pairId);
        if (slots.length === 0) return -1;
        var stored = this._itbMainEquipmentSlots[pairId];
        if (slots.indexOf(stored) >= 0) return stored;
        this._itbMainEquipmentSlots[pairId] = slots[0];
        return slots[0];
    };

    Game_Actor.prototype.setITBMainEquipmentSlot = function(pairId, slotId) {
        var slots = this.itbSlotsInEquipmentPair(pairId);
        if (slots.indexOf(slotId) < 0) return false;
        if (!this._itbMainEquipmentSlots) this._itbMainEquipmentSlots = {};
        this._itbMainEquipmentSlots[pairId] = slotId;
        this.refresh();
        return true;
    };

    Game_Actor.prototype.setITBMainEquipmentSlotForSlot = function(slotId) {
        var etypeId = equipmentSlotType(this, slotId);
        var pairs = DataManager.itbEquipmentSlotPairs();
        for (var i = 0; i < pairs.length; i++) {
            if (pairs[i].slotTypes.indexOf(etypeId) >= 0) {
                this.setITBMainEquipmentSlot(pairs[i].id, slotId);
                return true;
            }
        }
        return false;
    };

    //--------------------------------------------------------------------------
    // Equipment Adapter
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbIsHandItemAdapter = function(item) {
        return isHandItemAdapter(item);
    };

    Game_Actor.prototype.itbEquipmentItemData = function(slotId) {
        if (!this._itbEquipmentItems) this._itbEquipmentItems = {};
        return this._itbEquipmentItems[slotId] || null;
    };

    Game_Actor.prototype.itbItemInEquipmentSlot = function(slotId) {
        return resolveDatabaseItem(this.itbEquipmentItemData(slotId));
    };

    Game_Actor.prototype.itbEquipmentInSlot = function(slotId) {
        var item = this.equips()[slotId];
        if (isHandItemAdapter(item)) return this.itbItemInEquipmentSlot(slotId);
        return item || null;
    };

    Game_Actor.prototype.itbSetEquipmentItem = function(slotId, item) {
        if (!this._itbEquipmentItems) this._itbEquipmentItems = {};
        if (!item) {
            delete this._itbEquipmentItems[slotId];
            return true;
        }
        var data = itemDatabaseData(item);
        if (!data) return false;
        this._itbEquipmentItems[slotId] = data;
        return true;
    };

    //-------------------------------------------------------------------------
    // Equip a represented item
    //-------------------------------------------------------------------------

    Game_Actor.prototype.itbEquipItem = function(slotId, item) {
        if (!item) return false;
        var adapter = handItemAdapter();
        if (!adapter) {
            console.error("ITB Equipment: Hand Item adapter not found.");
            return false;
        }
        if (isHandItemAdapter(item)) return false;
        var slotList = this.equipSlotList();
        var slot = slotList[slotId];
        if (!slot) return false;
        if (!slot.canEquip(adapter)) return false;
        if (!this.canEquip(adapter)) return false;
        if (!$gameParty.hasItem(item)) return false;
        var oldAdapter = this.equips()[slotId];
        var oldRepresentedItem = isHandItemAdapter(oldAdapter)
            ? this.itbItemInEquipmentSlot(slotId)
            : null;
        // Remove the actual item from party inventory.
        $gameParty.loseItem(item, 1);
        // Provide the placeholder to HIME's equipment system.
        $gameParty.gainItem(adapter, 1);
        this.changeEquip(slotId, adapter);
        // Confirm that the adapter occupies the requested slot.
        if (this.equips()[slotId] !== adapter) {
            $gameParty.loseItem(adapter, 1);
            $gameParty.gainItem(item, 1);
            return false;
        }
        // HIME returns the old adapter to party inventory when replacing
        // an adapter with another adapter. Remove that returned placeholder.
        if (oldAdapter === adapter) {
            $gameParty.loseItem(adapter, 1);
            if (oldRepresentedItem) $gameParty.gainItem(oldRepresentedItem, 1);
        }
        this.itbSetEquipmentItem(slotId, item);
        this.setITBMainEquipmentSlotForSlot(slotId);
        this.refresh();
        if (DEBUG_EQUIPMENT) {
            console.log("ITB EQUIP ITEM", this.name(), slotId, item.name);
        }
        return true;
    };

    //-------------------------------------------------------------------------
    // Unequip a represented item
    //-------------------------------------------------------------------------

    Game_Actor.prototype.itbUnequipItem = function(slotId) {
        var current = this.equips()[slotId];
        if (!isHandItemAdapter(current)) return this.changeEquip(slotId, null);
        var representedItem = this.itbItemInEquipmentSlot(slotId);
        if (!representedItem) {
            console.warn(
                "ITB Equipment: Adapter has no represented item.",
                this.name(),
                slotId
            );
            return false;
        }
        this.changeEquip(slotId, null);
        if (this.equips()[slotId] === current) return false;
        // changeEquip's wrapper returns the represented item to inventory.
        return true;
    };

    //-------------------------------------------------------------------------
    // Intercept removal of an adapter through HIME changeEquip
    //-------------------------------------------------------------------------

    var Equipment_GA_changeEquip = Game_Actor.prototype.changeEquip;
    Game_Actor.prototype.changeEquip = function(slotId, item) {
        var oldItem = this.equips()[slotId];
        Equipment_GA_changeEquip.call(this, slotId, item);
        var newItem = this.equips()[slotId];
        if (isHandItemAdapter(oldItem) && !isHandItemAdapter(newItem)) {
            var representedItem = this.itbItemInEquipmentSlot(slotId);
            this.itbSetEquipmentItem(slotId, null);
            // HIME has returned the adapter to party inventory.
            $gameParty.loseItem(handItemAdapter(), 1);
            if (representedItem) $gameParty.gainItem(representedItem, 1);
            if (DEBUG_EQUIPMENT) {
                console.log(
                    "ITB UNEQUIP ADAPTER",
                    this.name(),
                    slotId,
                    representedItem ? representedItem.name : null
                );
            }
        }
    };

    //-------------------------------------------------------------------------
    // Equipment Initiative
    //-------------------------------------------------------------------------

    Game_Actor.prototype.itbEquipInitiativeForSlot = function(slotId) {
        return DataManager.itbEquipInitiative(this.equips()[slotId]);
    };

    //--------------------------------------------------------------------------
    // Learned skills
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbLearnedSkillIds = function() {
        return this._skills ? this._skills.slice() : [];
    };

    //--------------------------------------------------------------------------
    // Equipment-granted skills
    //--------------------------------------------------------------------------
    
    /* Game_Actor.prototype.itbEquipmentGrantedSkillIds = function() {
        var equips = this.equips();
        var traitCode = Game_BattlerBase.TRAIT_SKILL_ADD;
        var skillIds = [];
        equips.forEach(function(item) {
            if (!item || !item.traits) return;
            item.traits.forEach(function(trait) {
                if (trait.code !== traitCode) return;
                var skillId = Number(trait.dataId);
                if (skillId <= 0) return;
                if (!$dataSkills[skillId]) return;
                if (skillIds.indexOf(skillId) < 0) skillIds.push(skillId);
            });
        });
        return skillIds;
    }; */

    Game_Actor.prototype.itbEquipmentSkillIds = function() {
        var learned = this._skills || [];
        var granted = [];
        var equips = this.equips();
        for (var i = 0; i < equips.length; i++) {
            var item = equips[i];
            if (!item || !item.traits) continue;
            for (var j = 0; j < item.traits.length; j++) {
                var trait = item.traits[j];
                if (
                    trait.code === Game_BattlerBase.TRAIT_SKILL_ADD &&
                    learned.indexOf(trait.dataId) >= 0 &&
                    granted.indexOf(trait.dataId) < 0
                ) {
                    granted.push(trait.dataId);
                }
            }
        }
        return granted;
    };

    var Equipment_GA_skills = Game_Actor.prototype.skills;
    Game_Actor.prototype.skills = function() {
        var skills = Equipment_GA_skills.call(this);
        var learned = this._skills || [];
        var equipmentGranted = [];
        var equips = this.equips();
        for (var i = 0; i < equips.length; i++) {
            var item = equips[i];
            if (!item || !item.traits) continue;
            for (var j = 0; j < item.traits.length; j++) {
                var trait = item.traits[j];
                if (
                    trait.code === Game_BattlerBase.TRAIT_SKILL_ADD &&
                    equipmentGranted.indexOf(trait.dataId) < 0
                ) {
                    equipmentGranted.push(trait.dataId);
                }
            }
        }
        // Filter equipment-granted skills to learned skills only
        return skills.filter(function(skill) {
            if (!skill) return false;
            if (equipmentGranted.indexOf(skill.id) >= 0) {
                return learned.indexOf(skill.id) >= 0;
            }
            return true;
        });
    };

    //-------------------------------------------------------------------------
    // Required equipment
    //-------------------------------------------------------------------------

    Game_Actor.prototype.itbHasRequiredEquipment = function(skill) {
        if (!skill || !skill.requiredEquipmentTypeId) return true;
        var requiredType = skill.requiredEquipmentTypeId;
        var slots = this.equipSlotList();
        for (var i = 0; i < slots.length; i++) {
            if (equipmentSlotType(this, i) !== requiredType) continue;
            var item = this.equips()[i];
            if (item) return true;
        }
        return false;
    };

    //-------------------------------------------------------------------------
    // Actual equipment access
    //-------------------------------------------------------------------------

    /*
     * Use this helper whenever the UI needs to display an equipped item.
     *
     * For ordinary equipment it returns the database object directly.
     * For Hand Item adapters it returns the represented item.
     */

    Game_Actor.prototype.itbEquippedItems = function() {
        var result = [];
        for (var i = 0; i < this.equips().length; i++) {
            result.push(this.itbEquipmentInSlot(i));
        }
        return result;
    };

    //--------------------------------------------------------------------------
    // Equipment-dependent skills
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbEquipmentSkills = function() {
        var learnedSkills = this.itbLearnedSkillIds();
        var grantedSkills = this.itbEquipmentGrantedSkillIds();
        return learnedSkills
            .filter(function(skillId) {
                return grantedSkills.indexOf(skillId) >= 0;
            })
            .map(function(skillId) {
                return $dataSkills[skillId];
            })
            .filter(function(skill) {
                return !!skill;
            });
    };

    //--------------------------------------------------------------------------
    // Check equipment skill availability
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbHasEquipmentSkill = function(skillId) {
        if (!this.isLearnedSkill(skillId)) return false;
        return this.itbEquipmentGrantedSkillIds()
            .indexOf(skillId) >= 0;
    };

    //--------------------------------------------------------------------------
    // Equipment Skill Sources
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbEquipmentSkillSources = function(skillId) {
        var slots = this.itbEquipmentSlots();
        var traitCode = Game_BattlerBase.TRAIT_SKILL_ADD;
        var sources = [];
        slots.forEach(function(slot) {
            var item = slot.item;
            if (!item || !item.traits) return;
            var grantsSkill = item.traits.some(function(trait) {
                return trait.code === traitCode &&
                    Number(trait.dataId) === skillId;
            });
            if (grantsSkill) {
                sources.push({
                    slotId: slot.slotId,
                    etypeId: slot.etypeId,
                    item: item
                });
            }
        });
        return sources;
    };

    //--------------------------------------------------------------------------
    // Equipment State
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbEquipmentState = function() {
        return this.itbEquipmentSlots().map(function(slot) {
            var item = slot.item;
            return {
                slotId: slot.slotId,
                etypeId: slot.etypeId,
                item: item,
                itemId: item ? item.id : 0,
                isWeapon: item ? DataManager.isWeapon(item) : false,
                isArmor: item ? DataManager.isArmor(item) : false
            };
        });
    };

    //==========================================================================
    // Game_BattlerBase
    //==========================================================================

    var Equipment_GBB_meetsSkillConditions = Game_BattlerBase.prototype.meetsSkillConditions;
    Game_BattlerBase.prototype.meetsSkillConditions = function(skill) {
        if (!Equipment_GBB_meetsSkillConditions.call(this, skill)) return false;
        if (this.isActor && this.isActor()) return this.itbHasRequiredEquipment(skill);
        return true;
    };

    //==========================================================================
    // Window_ActorCommand
    //==========================================================================

    //--------------------------------------------------------------------------
    // Equipment Slots UI
    //--------------------------------------------------------------------------
    
    // Slot indices follow the current HIME base-slot notetag order:
    // 0: Weapon w1, 1: Weapon, 2: Arm, 3: Arm, 4: Legs,
    // 5: Head, 6: Body, 7: Waist, 8: Accessory.
    //
    // Display order:
    // Head       | Body | Accessory
    // Arm 1      | Belt | Arm 2
    // Hand 1     | Legs | Hand 2

    // Preserve the original action-row position. The equipment panel
    // occupies the space immediately before the action rows.
    var Equipment_WAC_actionRowStartX = Window_ActorCommand.prototype.actionRowStartX;
    Window_ActorCommand.prototype.equipmentSlotPanelStartX = function() {
        return Equipment_WAC_actionRowStartX.call(this);
    };

    Window_ActorCommand.prototype.actionRowStartX = function() {
        return this.equipmentSlotPanelStartX() + 108;
    };

    //----------------------------------------------------------------------
    // Refresh equipment slot display
    //----------------------------------------------------------------------

    Window_ActorCommand.prototype.refreshITBEquipmentSlots = function() {
        if (this._itbEquipmentSlotSprites) {
            this._itbEquipmentSlotSprites.forEach(function(sprite) {
                if (sprite && sprite.parent) sprite.parent.removeChild(sprite);
            });
        }
        this._itbEquipmentSlotSprites = [];
        var actor = this._actor || BattleManager.actor();
        if (!actor) return;
        /* console.log("Equipment UI actor:", actor.name());
        actor.equipSlotList().forEach(function(slot, index) {
            console.log(
                "Equipment slot",
                index,
                "etypeId:", slot.etypeId(),
                "equipped:", actor.equips()[index],
                "resolved:", actor.itbEquipmentInSlot(index)
            );
        });
        console.log("Raw actor equips:", actor._equips);
        console.log("Actor database starting equips:",
            $dataActors[actor.actorId()].equips);
        console.log("HIME equipped objects:", actor.equips());
        */
        var startX = this.equipmentSlotPanelStartX();
        var startY = this.uiStartY() - 1;
        // Equipment panel background
        var panel = new Sprite(ImageManager.loadSystem("EquipSlotPanel-96"));
        panel.x = startX;
        panel.y = startY;
        panel.opacity = 205;
        this.addChild(panel);
        this._itbEquipmentSlotSprites.push(panel);
        // Equipped item icons
        ITB_EquipmentSlotLayout.forEach(function(entry) {
            var item = actor.itbEquipmentInSlot(entry.slotId);
            if (!item) return;
            var icon = this.createIconSprite(item.iconIndex);
            icon.x = startX + entry.col * 32 + 1;
            icon.y = startY + entry.row * 32 + 1;
            this.addChild(icon);
            this._itbEquipmentSlotSprites.push(icon);
        }, this);
        /* var slots = actor.equipSlotList();
        if (!slots) return;
        var startX = this.equipmentSlotPanelStartX();
        var spacing = this.uiSpacing();
        ITB_EquipmentSlotLayout.forEach(function(entry, index) {
            var slotId = entry.slotId;
            var col = index % 3;
            var row = Math.floor(index / 3);
            // Create the slot background.
            var bitmap = new Bitmap(32, 32);
            bitmap.fillRect(0, 0, 32, 32, "rgba(255,255,255,0.45)");
            bitmap.fillRect(1, 1, 30, 30, "rgba(0,0,0,0.65)");
            var tile = new Sprite(bitmap);
            tile.x = startX + col * spacing;
            tile.y = this.uiStartY() + row * spacing;
            // Resolve the actual item, including Hand Item adapters.
            var item = null;
            if (slotId < slots.length) item = actor.itbEquipmentInSlot(slotId);
            if (item) {
                // Display the represented equipment's icon.
                var icon = this.createIconSprite(item.iconIndex);
                icon.x = 0;
                icon.y = 0;
                tile.addChild(icon);
            } else {
                // Empty slots display their body-part label.
                bitmap.fontSize = 9;
                bitmap.textColor = "#ffffff";
                bitmap.outlineColor = "#000000";
                bitmap.outlineWidth = 2;
                bitmap.drawText(entry.label, 0, 0, 32, 32, "center");
            }
            this.addChild(tile);
            this._itbEquipmentSlotSprites.push(tile);
        }, this); */
    };

    //----------------------------------------------------------------------
    // Refresh equipment display with the action panel
    //----------------------------------------------------------------------

    var ITB_Equipment_WAC_refreshITBActionPanel = Window_ActorCommand.prototype.refreshITBActionPanel;
    Window_ActorCommand.prototype.refreshITBActionPanel = function() {
        ITB_Equipment_WAC_refreshITBActionPanel.call(this);
        this.refreshITBEquipmentSlots();
    };

})();