//=============================================================================
// JAG_ITB_Equipment.js
//=============================================================================
/*:
 * @plugindesc Equipment mechanics for JAG-ITB.
 *
 * Implements main/secondary equipment slots, equipment-dependent
 * skills and equipment requirements.
 *
 * Requires:
 * - HIME Equip Slots Core
 *
 * This plugin does not modify the equipment interface.
 *
 * @author JG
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
 * NOTETAGS
 * ============================================================================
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

    //var parameters = PluginManager.parameters("JAG_ITB_Equipment");
    //var HAND_ITEM_WEAPON_ID = Number(parameters["Hand Item Weapon ID"] || 1);
    var ITB_EquipmentSlotLayout = [
        { slotId: 7, col: 0, row: 0 }, // Belt
        { slotId: 5, col: 1, row: 0 }, // Head
        { slotId: 8, col: 2, row: 0 }, // Accessory
        { slotId: 3, col: 0, row: 1 }, // Arm 1
        { slotId: 6, col: 1, row: 1 }, // Body
        { slotId: 2, col: 2, row: 1 }, // Arm 2
        { slotId: 1, col: 0, row: 2 }, // Hand 1
        { slotId: 4, col: 1, row: 2 }, // Legs
        { slotId: 0, col: 2, row: 2 }  // Hand 2
    ];

    var DEBUG_EQUIPMENT = false;

    //==========================================================================
    // Helpers
    //==========================================================================

    /* function handItemAdapter() {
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
    } */

    function equipmentSlotType(actor, slotId) {
        if (!actor || !actor.equipSlotList) return 0;
        var slot = actor.equipSlotList()[slotId];
        return slot ? slot.etypeId() : 0;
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

    function itbEquipSkill() {
        return $dataSkills.find(function(skill) {
            return skill && skill.name === "Equip";
        }) || null;
    }

    function itbEquipmentActionItem(type, id) {
        if (type === "weapon") return $dataWeapons[id] || null;
        if (type === "armor") return $dataArmors[id] || null;
        return null;
    }

    function itbEquipmentItemType(item) {
        if (DataManager.isWeapon(item)) return "weapon";
        if (DataManager.isArmor(item)) return "armor";
        return null;
    }

    function itbEquipmentSlotCanEquip(actor, slotId, item) {
        if (!actor || !item) return false;
        var slot = actor.equipSlotList()[slotId];
        if (!slot || !slot.canEquip(item)) return false;
        return actor.canEquip(item);
    }

    /* function itbWithEquipmentActionDefinition(action, callback) {
        if (!action || !action._itbEquipmentItem) return callback();
        var hadOwnItem = Object.prototype.hasOwnProperty.call(action, "item");
        var originalItem = action.item;
        action.item = function() {
            return this._itbEquipmentItem;
        };
        try {
            return callback();
        } finally {
            if (hadOwnItem) {
                action.item = originalItem;
            } else {
                delete action.item;
            }
        }
    } */

    /* function itbEquipmentEventId(item) {
        if (DataManager.isWeapon(item)) return 1000000 + item.id;
        if (DataManager.isArmor(item)) return 2000000 + item.id;
        return 0;
    } */

    function itbSetEquipCarrier(action, item, slotId) {
        var equipSkill = itbEquipSkill();
        if (!equipSkill || !item) return false;
        // Equip provides the action structure.
        // Equipment overrides the corresponding action properties.
        var actionDefinition = Object.assign({}, equipSkill, item);
        // Retain the identity and destination of the equipment operation.
        actionDefinition._itbEquipmentActionDefinition = true;
        // actionDefinition.equipmentAction = "equip";
        // actionDefinition.equipmentItemType = itbEquipmentItemType(item);
        // actionDefinition.equipmentItemId = item.id;
        // actionDefinition.equipmentSlotId = slotId;
        action._itbEquipmentCarrierItem = actionDefinition;
        action._itbEquipmentItem = item;
        action._itbEquipmentSlotId = slotId;
        return true;
    }

    function itbEquipmentActionDefinition(type, id, slotId) {
        var equipSkill = itbEquipSkill();
        var item = itbEquipmentActionItem(type, id);
        if (!equipSkill || !item) return null;
        var actionDefinition = Object.assign({}, equipSkill, item);
        actionDefinition.equipmentAction = "equip";
        actionDefinition.equipmentItemType = type;
        actionDefinition.equipmentItemId = id;
        actionDefinition.equipmentSlotId = slotId;
        return actionDefinition;
    }

    //==========================================================================
    // BattleManager.ITB_UI
    //==========================================================================

    //--------------------------------------------------------------------------
    // Equipment row
    //--------------------------------------------------------------------------

    BattleManager.ITB_UI.getItemRows = function(actor) {
        var actions = [];
        var selectedSlotId = this._selectedEquipmentSlotId;
        var equippedItem = actor.itbEquipmentInSlot(selectedSlotId);
        // Unequip action
        var unequipSkillId = $dataSkills.findIndex(function(skill) {
            return skill && skill.name === "Unequip";
        });
        var unequipSkill = unequipSkillId >= 0 ? $dataSkills[unequipSkillId] : null;
        if (unequipSkill) {
            actions.push({
                id: unequipSkill.id,
                type: "skill",
                name: "Unequip",
                iconIndex: unequipSkill.iconIndex,
                discipline: "equipment",
                enabled: !!equippedItem && actor.canUse(unequipSkill),
                selectable: !!equippedItem &&
                    BattleManager.ITB_UI.isActionUsable(actor, unequipSkill)
            });
        }
        // Inventory items
        $gameParty.allItems().forEach(function(item) {
            var isItem = DataManager.isItem(item);
            var equipmentType = itbEquipmentItemType(item);
            //var isWeapon = DataManager.isWeapon(item);
            //var isArmor = DataManager.isArmor(item);
            if (!isItem && !equipmentType) return;
            // Weapons and armors must be compatible with the selected slot.
            // Database Items are used directly and are not equipment.
            if (equipmentType && !itbEquipmentSlotCanEquip(actor, selectedSlotId, item)) return;
            var actionData = {
                id: item.id,
                type: isItem ? "item" : equipmentType,
                name: item.name,
                iconIndex: item.iconIndex,
                discipline: "equipment",
                enabled: isItem
                    ? actor.canUse(item)
                    : !!itbEquipSkill() && actor.canUse(itbEquipSkill()),
                selectable: BattleManager.ITB_UI.isActionUsable(actor, item),
                consumable: item.consumable,
                quantity: $gameParty.numItems(item)
            };
            if (equipmentType) {
                actionData.equipmentAction = "equip";
                actionData.slotId = selectedSlotId;
            }
            actions.push(actionData);
        });
        var selectedSlot = ITB_EquipmentSlotLayout.find(function(entry) {
            return entry.slotId === selectedSlotId;
        });
        var frame = selectedSlot ? selectedSlot.row * 3 + selectedSlot.col : 6;
        return [{
            discipline: "equipment",
            image: null,
            imageFrame: frame,
            equippedItemIconIndex: equippedItem ? equippedItem.iconIndex : 0,
            actions: actions
        }];
    };

    //--------------------------------------------------------------------------
    // Equipment slot selection
    //--------------------------------------------------------------------------

    BattleManager.ITB_UI.setSelectedEquipmentSlot = function(slotId) {
        this._selectedEquipmentSlotId = slotId;
    };

    //--------------------------------------------------------------------------
    // Read-oriented cache of connector conditions
    //--------------------------------------------------------------------------

    var Equipment_BMITB_UI_refreshConnectorValidation = BattleManager.ITB_UI.refreshConnectorValidation;
    BattleManager.ITB_UI.refreshConnectorValidation = function(actor, target) {
        Equipment_BMITB_UI_refreshConnectorValidation.call(this, actor, target);
        if (!actor) return;
        // Exception: validate Unequip as a skill in the item menu.
        if (this._actionMode === "items") {
            var unequipSkill = $dataSkills.find(function(skill) {
                return skill && skill.name === "Unequip";
            });
            if (unequipSkill) {
                var unequipAction = new Game_Action(actor);
                unequipAction.setSkill(unequipSkill.id);
                var state = BattleManager.connectorValidationState(
                    actor,
                    target || this._targetBrowseTarget
                );
                this._connectorValidation["unequip:" + unequipSkill.id] =
                    unequipAction.connectorValidation(state, actor);
            }
        }
    };

    //--------------------------------------------------------------------------
    // Connector validation helpers
    //--------------------------------------------------------------------------

    BattleManager.ITB_UI.getConnectorValidation = function(item) {
        if (!item) return null;
        // Unequip has a separate cache entry in the item menu.
        if (this._actionMode === "items") {
            if($dataSkills[item.id] === item && item.name === "Unequip") {
                return this._connectorValidation["unequip:" + item.id] || null;
            }
        }
        return this._connectorValidation[item.id] || null;
    };

    //--------------------------------------------------------------------------
    // Reconstruct action object
    //--------------------------------------------------------------------------

    BattleManager.ITB_UI.databaseAction = function(actionData) {
        if (!actionData) return null;
        if (actionData.equipmentAction === "equip") {
            return itbEquipmentActionDefinition(
                actionData.equipmentItemType || actionData.type,
                actionData.equipmentItemId || actionData.id,
                actionData.equipmentSlotId !== undefined
                    ? actionData.equipmentSlotId
                    : actionData.slotId
            );
        }
        if (actionData.type === "skill") return $dataSkills[actionData.id];
        if (actionData.type === "item") return $dataItems[actionData.id];
        if (actionData.type === "weapon") return $dataWeapons[actionData.id];
        if (actionData.type === "armor") return $dataArmors[actionData.id];
        return null;
    };

    //--------------------------------------------------------------------------
    // Recover database object
    //--------------------------------------------------------------------------

    BattleManager.ITB_UI.actionObject = function(actionData) {
        if (!actionData) return null;
        if (actionData.equipmentAction === "equip") {
            return itbEquipmentActionDefinition(
                actionData.equipmentItemType || actionData.type,
                actionData.equipmentItemId || actionData.id,
                actionData.equipmentSlotId !== undefined
                    ? actionData.equipmentSlotId
                    : actionData.slotId
            );
        }
        var actionId = actionData.id;
        if (!actionId) return null;
        // UI action data
        if (actionData.type) {
            if (actionData.type === "skill") return $dataSkills[actionId];
            if (actionData.type === "item") return $dataItems[actionId];
            if (actionData.type === "weapon") return $dataWeapons[actionId];
            if (actionData.type === "armor") return $dataArmors[actionId];
            return null;
        }
        // Ordinary queued action data
        return actionData.isItem ? $dataItems[actionId] : $dataSkills[actionId];
    };

    //--------------------------------------------------------------------------
    // Check equipment action usability and scope
    //--------------------------------------------------------------------------

    var Equipment_ITB_isActionUsable = BattleManager.ITB_UI.isActionUsable;
    BattleManager.ITB_UI.isActionUsable = function(actor, item) {
        if (item && item.equipmentAction === "equip") {
            var equipmentItem = itbEquipmentActionItem(
                item.equipmentItemType,
                item.equipmentItemId
            );
            var equipSkill = itbEquipSkill();
            return !!(
                actor &&
                equipSkill &&
                equipmentItem &&
                actor.canUse(equipSkill) &&
                itbEquipmentSlotCanEquip(
                    actor,
                    item.equipmentSlotId,
                    equipmentItem
                )
            );
        }
        return Equipment_ITB_isActionUsable.call(this, actor, item);
    };

    var Equipment_ITB_isActionScopeCompatible = BattleManager.ITB_UI.isActionScopeCompatible;
    BattleManager.ITB_UI.isActionScopeCompatible = function(actor, item, target) {
        if (item && item.equipmentAction === "equip") {
            return !!(
                actor &&
                target === actor &&
                item.scope === itbEquipSkill().scope
            );
        }
        return Equipment_ITB_isActionScopeCompatible.call(this, actor, item, target);
    };

    //--------------------------------------------------------------------------
    // Equipment connector validation cache
    //--------------------------------------------------------------------------

    var Equipment_ITB_refreshConnectorValidation = BattleManager.ITB_UI.refreshConnectorValidation;
    BattleManager.ITB_UI.refreshConnectorValidation = function(actor, target) {
        Equipment_ITB_refreshConnectorValidation.call(this, actor, target);
        if (!actor || this._actionMode !== "items") return;
        var state = BattleManager.connectorValidationState(
            actor,
            target || this._targetBrowseTarget
        );
        if (!state) return;
        var slotId = this._selectedEquipmentSlotId;
        var equipSkill = itbEquipSkill();
        if (!equipSkill) return;
        $gameParty.allItems().forEach(function(item) {
            var type = itbEquipmentItemType(item);
            if (!type) return;
            if (!itbEquipmentSlotCanEquip(actor, slotId, item)) return;
            var action = new Game_Action(actor);
            action.setITBEquipmentAction(item, slotId);
            var key = type + ":" + item.id;
            this._connectorValidation[key] =
                action.connectorValidation(state, actor);
        }, this);
    };

    //--------------------------------------------------------------------------
    // Retrieve equipment validation using type-qualified key.
    //--------------------------------------------------------------------------

    var Equipment_ITB_getConnectorValidation = BattleManager.ITB_UI.getConnectorValidation;
    BattleManager.ITB_UI.getConnectorValidation = function(item) {
        if (item && item.equipmentAction === "equip") {
            var key = item.equipmentItemType + ":" + item.equipmentItemId;
            return this._connectorValidation[key] || null;
        }
        return Equipment_ITB_getConnectorValidation.call(this, item);
    };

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
            this.processRequiredEquipmentNotetags($dataSkills);
            // Action properties on weapons and armors.
            this.processEquipmentActionNotetags($dataWeapons);
            this.processEquipmentActionNotetags($dataArmors);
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
    // Equip action notetag parsin
    //-------------------------------------------------------------------------

    DataManager.processEquipmentActionNotetags = function(group) {
        var initiativeRegex = /<Initiative:\s*(\d+)>/i;
        var selfStateRegex = /<SelfState:\s*(\d+)(?:\s*,\s*(-?\d+))?\s*>/i;
        for (var n = 1; n < group.length; n++) {
            var obj = group[n];
            if (!obj) continue;
            // Initiative
            obj.initiative = 30;
            var initiativeMatch = initiativeRegex.exec(obj.note);
            if (initiativeMatch) obj.initiative = Number(initiativeMatch[1]);
            // Self-state
            obj.selfState = null;
            var selfStateMatch = selfStateRegex.exec(obj.note);
            if (selfStateMatch) {
                obj.selfState = {
                    stateId: Number(selfStateMatch[1]),
                    offset: Number(selfStateMatch[2] || 0)
                };
            }
            // Action connectors
            this.processActionConnectorNotetags([null, obj]);
            // Connector effects
            this.processConnectorEffectsNotetags([null, obj]);
        }
    }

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

    //--------------------------------------------------------------------------
    // Extend skill classification
    //--------------------------------------------------------------------------

    var Equipment_DM_isSkill = DataManager.isSkill;
    DataManager.isSkill = function(item) {
        return Equipment_DM_isSkill.call(this, item) ||
            !!(item && item._itbEquipmentActionDefinition);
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
        //this._itbEquipmentItems = {};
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
    // Equipment access
    //--------------------------------------------------------------------------

    Game_Actor.prototype.itbEquipmentInSlot = function(slotId) {
        return this.equips()[slotId] || null;
    };

    //--------------------------------------------------------------------------
    // Equipment Adapter
    //--------------------------------------------------------------------------
    
    /* Game_Actor.prototype.itbIsHandItemAdapter = function(item) {
        return isHandItemAdapter(item);
    };

    // Hand Item adapter is exempt from weapon-type restrictions.
    var Equipment_GA_canEquip = Game_Actor.prototype.canEquip;
    Game_Actor.prototype.canEquip = function(item) {
        if (isHandItemAdapter(item)) return true;
        return Equipment_GA_canEquip.call(this, item);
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
    }; */

    //-------------------------------------------------------------------------
    // Equip a represented item
    //-------------------------------------------------------------------------

    /* Game_Actor.prototype.itbEquipItem = function(slotId, item) {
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
    }; */

    //-------------------------------------------------------------------------
    // Unequip a represented item
    //-------------------------------------------------------------------------

    /* Game_Actor.prototype.itbUnequipItem = function(slotId) {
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
    }; */

    //-------------------------------------------------------------------------
    // Intercept removal of an adapter through HIME changeEquip
    //-------------------------------------------------------------------------

    /* var Equipment_GA_changeEquip = Game_Actor.prototype.changeEquip;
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
    }; */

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
    
    Game_Actor.prototype.itbEquipmentGrantedSkillIds = function() {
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
    };

    Game_Actor.prototype.itbEquipmentSkillIds = function() {
        var learned = this._skills || [];
        var granted = this.itbEquipmentGrantedSkillIds();
        return granted.filter(function(skillId) {
            return learned.indexOf(skillId) >= 0;
        });
    };

    var Equipment_GA_skills = Game_Actor.prototype.skills;
    Game_Actor.prototype.skills = function() {
        var skills = Equipment_GA_skills.call(this);
        var learned = this._skills || [];
        var equipmentGranted = this.itbEquipmentGrantedSkillIds();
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

    Game_Actor.prototype.itbHasRequiredEquipment = function(skill, equipmentState) {
        if (!skill || !skill.requiredEquipmentTypeId) return true;
        var requiredType = skill.requiredEquipmentTypeId;
        var state = equipmentState || this.itbEquipmentState();
        return state.some(function(slot) {
            return slot.etypeId === requiredType && !!slot.item;
        });
        /* var slots = this.equipSlotList();
        for (var i = 0; i < slots.length; i++) {
            if (equipmentSlotType(this, i) !== requiredType) continue;
            var item = this.equips()[i];
            if (item) return true;
        }
        return false; */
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
        return this.equips().slice();
        /* var result = [];
        for (var i = 0; i < this.equips().length; i++) {
            result.push(this.itbEquipmentInSlot(i));
        }
        return result; */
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
    // Equipment state
    //--------------------------------------------------------------------------
    
    Game_Actor.prototype.itbEquipmentState = function() {
        return this.itbEquipmentSlots().map(function(slot) {
            var item = slot.item || null;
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

    Game_Actor.prototype.itbEquipmentStateOnExecution = function(queueIndex) {
        var state = this.itbEquipmentState();
        var queue = this._actionQueue || [];
        for (var i = 0; i < queueIndex && i < queue.length; i++) {
            var change = queue[i].equipmentChange;
            if (!change) continue;
            var slot = state.find(function(entry) {
                return entry.slotId === change.slotId;
            });
            if (slot) {
                slot.item = change.item || null;
                slot.itemId = change.item ? change.item.id : 0;
                slot.isWeapon = change.item ? DataManager.isWeapon(change.item) : false;
                slot.isArmor = change.item ? DataManager.isArmor(change.item) : false;
            }
        }
        return state;
    };

    //==========================================================================
    // Game_Action
    //==========================================================================

    //--------------------------------------------------------------------------
    // Initiative
    //--------------------------------------------------------------------------
    
    var Equipment_GA_initiative = Game_Action.prototype.initiative;
    Game_Action.prototype.initiative = function() {
        if (this._itbEquipmentItem) {
            return this._itbEquipmentItem.initiative || 0;
        }
        return Equipment_GA_initiative.call(this);
    };

    //--------------------------------------------------------------------------
    // Equipment action queue data
    //--------------------------------------------------------------------------
    
    var Equipment_GA_createQueueData = Game_Action.prototype.createQueueData;
    Game_Action.prototype.createQueueData = function() {
        var data = Equipment_GA_createQueueData.call(this);
        if (!data) return data;
        var item = this.item();
        // Unequip action
        var unequipSkill = $dataSkills.find(function(skill) {
            return skill && skill.name === "Unequip";
        });
        if (unequipSkill && item === unequipSkill) {
            var slotId = BattleManager.ITB_UI._selectedEquipmentSlotId;
            if (
                slotId !== undefined &&
                slotId !== null &&
                this.subject().itbEquipmentInSlot(slotId)
            ) {
                data.unequipSlotId = slotId;
            }
            return data;
        }
        // Equip action
        if (this._itbEquipmentItem) {
            var equipmentItem = this._itbEquipmentItem;
            var equipSkill = itbEquipSkill();
            if (!equipSkill) return null;
            data.id = equipSkill.id;
            data.isItem = false;
            data.isAttack = false;
            data.isGuard = false;
            data.equipmentAction = "equip";
            data.equipmentItemType = itbEquipmentItemType(equipmentItem);
            data.equipmentItemId = equipmentItem.id;
            data.equipmentSlotId = this._itbEquipmentSlotId;
            data.initiative = item.initiative || 0;
        }
        return data;
    };

    //--------------------------------------------------------------------------
    // Execute Equip / Unequip action
    //--------------------------------------------------------------------------
    
    /* var Equipment_GA_apply = Game_Action.prototype.apply;
    Game_Action.prototype.apply = function(target) {
        Equipment_GA_apply.call(this, target);
        var isUnequip = this._unequipSlotId !== undefined && this._unequipSlotId !== null;
        if (!isUnequip && !this._itbEquipmentItem) return;
        var actor = this.subject();
        if (target !== actor) return;
        if (isUnequip) {
            var slotId = this._unequipSlotId;
            // Remove the equipment and return it to the party inventory.
            if (actor.itbEquipmentInSlot(slotId)) actor.changeEquip(slotId, null);
        } else {
            var item = this._itbEquipmentItem;
            var slotId = this._itbEquipmentSlotId;
            if (!itbEquipmentSlotCanEquip(actor, slotId, item)) {
                console.warn(
                    "ITB Equipment: Equipment action is no longer valid.",
                    actor.name(),
                    item.name
                );
                return;
            }
            actor.changeEquip(slotId, item);
        }
    }; */

    var Equipment_GA_apply = Game_Action.prototype.apply;
    Game_Action.prototype.apply = function(target) {
        Equipment_GA_apply.call(this, target);
        if (this._unequipSlotId === undefined ||
            this._unequipSlotId === null) {
            return;
        }
        var actor = this.subject();
        if (target !== actor) return;
        var slotId = this._unequipSlotId;
        if (actor.itbEquipmentInSlot(slotId)) actor.changeEquip(slotId, null);
    };

    // Execute Equip once when the action is processed.
    var Equipment_GA_applyGlobal = Game_Action.prototype.applyGlobal;
    Game_Action.prototype.applyGlobal = function() {
        console.log("EQUIP DEBUG: applyGlobal entered");
        console.log("EQUIP DEBUG: action", {
            item: this.item() ? this.item().name : null,
            equipmentItem: this._itbEquipmentItem
                ? this._itbEquipmentItem.name
                : null,
            equipmentSlotId: this._itbEquipmentSlotId,
            subject: this.subject() ? this.subject().name() : null
        });
        Equipment_GA_applyGlobal.call(this);
        var item = this._itbEquipmentItem;
        if (!item) console.log("EQUIP DEBUG: no equipment item");
        if (!item) return;
        var actor = this.subject();
        var slotId = this._itbEquipmentSlotId;
        if (!actor || !actor.isActor()) console.log("EQUIP DEBUG: subject is not an actor");
        if (!actor || !actor.isActor()) return;
        if (!itbEquipmentSlotCanEquip(actor, slotId, item)) {
            console.warn(
                "ITB Equipment: Equipment action is no longer valid.",
                actor.name(),
                item.name
            );
            return;
        }
        actor.changeEquip(slotId, item);
        console.log("ITB EQUIP RESULT", {
            actor: actor.name(),
            item: item.name,
            slotId: slotId,
            equipped: actor.itbEquipmentInSlot(slotId) === item,
            remainingInInventory: $gameParty.numItems(item)
        });
    };

    //--------------------------------------------------------------------------
    // Equipment action helpers
    //--------------------------------------------------------------------------
    
    Game_Action.prototype.setITBEquipmentAction = function(item, slotId) {
        if (!item || slotId === undefined || slotId === null) return false;
        var equipSkill = itbEquipSkill();
        if (!equipSkill) {
            console.error('ITB Equipment: Database skill "Equip" not found.');
            return false;
        }
        this.setSkill(equipSkill.id);
        if (!itbSetEquipCarrier(this, item)) return false;
        this._itbEquipmentSlotId = slotId;
        return true;
    };

    Game_Action.prototype.itbActionDefinition = function() {
        return this._itbEquipmentItem || this.item();
    };

    //--------------------------------------------------------------------------
    // Add action specific carrier
    //--------------------------------------------------------------------------

    var Equipment_GA_item = Game_Action.prototype.item;
    Game_Action.prototype.item = function() {
        return this._itbEquipmentCarrierItem || Equipment_GA_item.call(this);
    };

    //==========================================================================
    // Game_Battler
    //==========================================================================

    var Equipment_GB_createActionFromQueueData = Game_Battler.prototype.createActionFromQueueData;
    Game_Battler.prototype.createActionFromQueueData = function(data) {
        var action = Equipment_GB_createActionFromQueueData.call(this, data);
        if (!action || !data) return action;
        // Unequip handling
        if (data.unequipSlotId !== undefined) {
            action._unequipSlotId = data.unequipSlotId;
        }
        // Equip handling
        if (data.equipmentAction === "equip") {
            var item = itbEquipmentActionItem(
                data.equipmentItemType,
                data.equipmentItemId
            );
            if (item) itbSetEquipCarrier(action, item, data.equipmentSlotId);
        }
        console.log("EQUIP RECONSTRUCTED", {
            queueData: data,
            actionItem: action.item() ? action.item().name : null,
            equipmentItem: action._itbEquipmentItem
                ? action._itbEquipmentItem.name
                : null,
            slotId: action._itbEquipmentSlotId
        });
        return action;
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
    // TouchInput
    //==========================================================================

    //--------------------------------------------------------------------------
    // Track mouse movement for item-menu hover
    //--------------------------------------------------------------------------

    var Equipment_TI_onMouseMove = TouchInput._onMouseMove;
    TouchInput._onMouseMove = function(event) {
        Equipment_TI_onMouseMove.call(this, event);
        if (!this._mousePressed && BattleManager.ITB_UI._actionMode === "items") {
            this._onMove(event.pageX, event.pageY);
        }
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
        if (BattleManager.ITB_UI._actionMode === "items") {
            return this.equipmentSlotPanelStartX();
        }
        return this.equipmentSlotPanelStartX() + 108;
    };

    //----------------------------------------------------------------------
    // Refresh equipment slot display
    //----------------------------------------------------------------------

    Window_ActorCommand.prototype.refreshITBEquipmentSlots = function() {
        this.clearITBEquipmentSlots();
        if (this._itbEquipmentSlotSprites) {
            this._itbEquipmentSlotSprites.forEach(function(sprite) {
                if (sprite && sprite.parent) sprite.parent.removeChild(sprite);
            });
        }
        this._itbEquipmentSlotSprites = [];
        var actor = this._actor || BattleManager.actor();
        if (!actor) return;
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
        //this._itbEquipmentSlotItemIcons = {};
        //this._itbHoveredEquipmentSlotId = null;
        ITB_EquipmentSlotLayout.forEach(function(entry) {
            var hitbox = new Sprite(new Bitmap(32, 32));
            hitbox.x = startX + entry.col * 32;
            hitbox.y = startY + entry.row * 32;
            hitbox._uiData = {
                region: "equipmentSlots",
                slotId: entry.slotId
            };
            this.addChild(hitbox);
            this._actionSprites.push(hitbox);
            this._itbEquipmentSlotSprites.push(hitbox);
            var item = actor.itbEquipmentInSlot(entry.slotId);
            if (!item) return;
            var icon = this.createIconSprite(item.iconIndex);
            icon.x = hitbox.x + 1;
            icon.y = hitbox.y + 1;
            //icon.visible = false;
            this.addChild(icon);
            this._itbEquipmentSlotSprites.push(icon);
            //this._itbEquipmentSlotItemIcons[entry.slotId] = icon;
        }, this);
    };

    //----------------------------------------------------------------------
    // Restore equipment slot hitboxes after scrolling
    //----------------------------------------------------------------------

    var Equipment_WAC_scrollITBActionRows = Window_ActorCommand.prototype.scrollITBActionRows;
    Window_ActorCommand.prototype.scrollITBActionRows = function(direction) {
        var previousScrollRow = this._scrollRow;
        Equipment_WAC_scrollITBActionRows.call(this, direction);
        if (
            this._scrollRow !== previousScrollRow &&
            BattleManager.ITB_UI._actionMode !== "items"
        ) {
            this.refreshITBEquipmentSlots();
        }
    };

    //----------------------------------------------------------------------
    // Refresh equipment display with the action panel
    //----------------------------------------------------------------------

    var Equipment_WAC_refreshITBActionPanel = Window_ActorCommand.prototype.refreshITBActionPanel;
    Window_ActorCommand.prototype.refreshITBActionPanel = function() {
        Equipment_WAC_refreshITBActionPanel.call(this);
        if (BattleManager.ITB_UI._actionMode === "items") {
            this.clearITBEquipmentSlots();
            return;
        }
        this.refreshITBEquipmentSlots();
    };

    //--------------------------------------------------------------------------
    // Hide equipment panel in item menu
    //--------------------------------------------------------------------------

    Window_ActorCommand.prototype.clearITBEquipmentSlots = function() {
        if (!this._itbEquipmentSlotSprites) return;
        this._itbEquipmentSlotSprites.forEach(function(sprite) {
            this.removeChild(sprite);
        }, this);
        this._itbEquipmentSlotSprites = [];
    };

    //----------------------------------------------------------------------
    // Equipment slot mouse hover
    //----------------------------------------------------------------------

    /* Window_ActorCommand.prototype.updateEquipmentSlotHover = function() {
        var icons = this._itbEquipmentSlotItemIcons;
        if (!icons) return;
        var hoveredSlotId = null;
        var mouseX = TouchInput.x - this.x;
        var mouseY = TouchInput.y - this.y;
        if (this.visible && BattleManager.ITB_UI._actionMode !== "items") {
            var startX = this.equipmentSlotPanelStartX();
            var startY = this.uiStartY() - 1;
            //var sprite = this.hitTestActionSprite(x, y);
            for (var i = 0; i < ITB_EquipmentSlotLayout.length; i++) {
                var entry = ITB_EquipmentSlotLayout[i];
                var x = startX + entry.col * 32;
                var y = startY + entry.row * 32;
                if (
                    mouseX >= x &&
                    mouseX < x + 32 &&
                    mouseY >= y &&
                    mouseY < y + 32
                ) {
                    hoveredSlotId = entry.slotId;
                    break;
                }
            }
        }
        Object.keys(icons).forEach(function(slotId) {
            icons[slotId].visible = Number(slotId) === hoveredSlotId;
        });
        // Log only when the pointer moves.
        // if (
        //     mouseX !== this._itbLastMouseX ||
        //     mouseY !== this._itbLastMouseY
        // ) {
        //     this._itbLastMouseX = mouseX;
        //     this._itbLastMouseY = mouseY;
        //     console.log("Equipment hover diagnostic:", {
        //         windowVisible: this.visible,
        //         actionMode: BattleManager.ITB_UI._actionMode,
        //         windowPosition: [this.x, this.y],
        //         pointer: [TouchInput.x, TouchInput.y],
        //         localPointer: [mouseX, mouseY],
        //         panelStart: [
        //             this.equipmentSlotPanelStartX(),
        //             this.uiStartY() - 1
        //         ],
        //         hoveredSlotId: hoveredSlotId,
        //         availableIcons: Object.keys(icons),
        //         iconStates: Object.keys(icons).map(function(slotId) {
        //             return {
        //                 slotId: slotId,
        //                 visible: icons[slotId].visible,
        //                 hasParent: !!icons[slotId].parent
        //             };
        //         })
        //     });
        // }
        // if (!this._itbMouseMoveDebugInstalled) {
        //     this._itbMouseMoveDebugInstalled = true;
        //     document.addEventListener("mousemove", function(event) {
        //         console.log("Mouse movement:", {
        //             browser: [event.pageX, event.pageY],
        //             rpgMaker: [TouchInput.x, TouchInput.y]
        //         });
        //     });
        // }
    }; */

    var Equipment_WAC_update = Window_ActorCommand.prototype.update;
    Window_ActorCommand.prototype.update = function() {
        Equipment_WAC_update.call(this);
        this.updateEquipmentItemHover();
    };

    Window_ActorCommand.prototype.updateEquipmentItemHover = function() {
        var equippedIcon = this._itbEquippedItemIcon;
        if (!equippedIcon) return;
        var hovered = false;
        if (this.visible && BattleManager.ITB_UI._actionMode === "items") {
            var x = TouchInput.x - this.x;
            var y = TouchInput.y - this.y;
            var sprite = this.hitTestActionSprite(x, y);
            hovered = !!(
                sprite &&
                sprite._uiData &&
                sprite._uiData.region === "equipmentSlots"
            );
        }
        equippedIcon.visible = hovered;
    };

    var Equipment_WAC_clearITBActionSprites = Window_ActorCommand.prototype.clearITBActionSprites;
    Window_ActorCommand.prototype.clearITBActionSprites = function() {
        if (this._itbEquippedItemIcon) {
            if (this._itbEquippedItemIcon.parent) {
                this._itbEquippedItemIcon.parent.removeChild(this._itbEquippedItemIcon);
            }
            this._itbEquippedItemIcon = null;
        }
        Equipment_WAC_clearITBActionSprites.call(this);
    };

    //--------------------------------------------------------------------------
    // Draw equipment rows
    //--------------------------------------------------------------------------

    Window_ActorCommand.prototype.drawDisciplineRows = function(rows) {
        if (!rows) return;
        var startX = this.actionRowStartX();
        var first = this._scrollRow;
        var last = Math.min(first + this.visibleRows(), rows.length);
        for (var rowIndex = first; rowIndex < last; rowIndex++) {
            var rowData = rows[rowIndex];
            var visibleRow = rowIndex - first;
            if (rowData.image) {
                var icon = this.createSystemSprite(rowData.image);
            } else {
                var icon = new Sprite(ImageManager.loadSystem("EquipSlotPanel-96"));
                var frame = rowData.imageFrame;
                var col = frame % 3;
                var row = Math.floor(frame / 3);
                icon.setFrame(col * 32, row * 32, 32, 32);
            }
            icon.x = startX;
            icon.y = this.uiStartY() + visibleRow * this.uiSpacing() + 1;
            this.addChild(icon);
            this._actionSprites.push(icon);
            if (rowData.discipline === "equipment") {
                icon._uiData = {region: "equipmentSlots"};
            }
            // Show the equipped item only while hovering over its equipment slot.
            var index = rowData.equippedItemIconIndex;
            if (BattleManager.ITB_UI._actionMode === "items" && index > 0) {
                var equippedIcon = this.createIconSprite(index);
                equippedIcon.x = icon.x;
                equippedIcon.y = icon.y;
                equippedIcon.visible = false;
                this.addChild(equippedIcon);
                this._itbEquippedItemIcon = equippedIcon;
            }
            rowData.actions.forEach(function(actionData, actionIndex) {
                var sprite = this.createIconSprite(actionData.iconIndex);
                sprite.x = startX + (actionIndex + 1) * this.uiSpacing() + 2;
                sprite.y = this.uiStartY() + visibleRow * this.uiSpacing();
                sprite._uiData = {
                    region: "actions",
                    row: rowIndex, // <-- REAL row
                    column: actionIndex,
                    action: actionData
                };
                if (actionData.consumable) {
                    var quantitySprite = this.createItemQuantitySprite(actionData.quantity);
                    sprite.addChild(quantitySprite);
                }
                // Queue marker
                sprite._queueMarker = new Sprite(ImageManager.loadSystem("check-mark-32"));
                sprite._queueMarker.anchor.x = 1;
                sprite._queueMarker.anchor.y = 1;
                sprite._queueMarker.x = Window_Base._iconWidth + 3;
                sprite._queueMarker.y = Window_Base._iconHeight + 4;
                sprite._queueMarker.scale.x = 1.2;
                sprite._queueMarker.scale.y = 1.2;
                sprite._queueMarker.visible = false;
                sprite.addChild(sprite._queueMarker);
                this.addChild(sprite);
                this._actionSprites.push(sprite);
            }, this);
        }
    };

    //--------------------------------------------------------------------------
    // Blink update
    //--------------------------------------------------------------------------

    /* Window_ActorCommand.prototype.updateEquippedItemBlink = function() {
        var sprite = this._itbEquippedItemIcon;
        if (!sprite || BattleManager.ITB_UI._actionMode !== "items") return;
        var frame = Graphics.frameCount % 60;
        var opacity = 255;
        if (frame < 30) {
            opacity = 255;
        } else if (frame < 36) {
            // Fade out.
            var progress = (frame - 24) / 8;
            opacity = Math.round(255 * (1 - progress));
        } else if (frame < 54) {
            opacity = 0;
        } else {
            // Fade in.
            var progress = (frame - 40) / 8;
            opacity = Math.round(255 * progress);
        }
        sprite.opacity = opacity;
        //var opacity = Graphics.frameCount % 48 < 32 ? 255 : 0;
        //if (sprite.opacity !== opacity) sprite.opacity = opacity;
    }; */

    //var Equipment_WAC_updateITBActionPanel = Window_ActorCommand.prototype.updateITBActionPanel;
    //Window_ActorCommand.prototype.updateITBActionPanel = function() {
    //    Equipment_WAC_updateITBActionPanel.call(this);
    //    this.updateEquippedItemBlink();
    //};

    //--------------------------------------------------------------------------
    // Use weapon/Armor when selecting an action
    //--------------------------------------------------------------------------

    Window_ActorCommand.prototype.onActionSelected = function(data) {
        var actor = BattleManager.actor();
        var reason = BattleManager.ITB_UI.getActionUnavailableReason(actor, data);
        var scene = SceneManager._scene;
        if (reason) {
            SoundManager.playBuzzer();
            if (scene._itbActionWindow) {
                scene._itbActionWindow.showReason(reason, data);
            }
            return;
        }
        if (scene._itbActionWindow) scene._itbActionWindow.hide();
        var action = BattleManager.inputtingAction();
        if (!action) return;
        if (data.equipmentAction === "equip") {
            var item = itbEquipmentActionItem(data.type, data.id);
            var equipSkill = itbEquipSkill();
            if (!item || !equipSkill) return;
            if (!action.setITBEquipmentAction(
                item,
                BattleManager.ITB_UI._selectedEquipmentSlotId
            )) {
                SoundManager.playBuzzer();
                return;
            }
            // var item = itbEquipmentActionItem(data.type, data.id);
            // if (!item || !action.setITBEquipmentAction(item, data.slotId)) {
            //     SoundManager.playBuzzer();
            //     return;
            // }
            // var equipSkill = itbEquipSkill();
            // actor.setLastBattleSkill(equipSkill);
        } else if (data.type === "skill") {
            action.setSkill(data.id);
            actor.setLastBattleSkill($dataSkills[data.id]);
        } else if (data.type === "item") {
            action.setItem(data.id);
            $gameParty.setLastItem($dataItems[data.id]);
        }
        scene.onSelectAction();
    };

    //--------------------------------------------------------------------------
    // Mouse Click
    //--------------------------------------------------------------------------

    Window_ActorCommand.prototype.updateMouseClick = function() {
        //console.log("Update Mouse Click", TouchInput.isTriggered());
        if (!TouchInput.isTriggered()) return;
        var x = TouchInput.x - this.x;
        var y = TouchInput.y - this.y;
        var sprite = this.hitTestActionSprite(x, y);
        // console.log("EQUIPMENT SLOT CLICK", {
        //     active: this.active,
        //     actionMode: BattleManager.ITB_UI._actionMode,
        //     targetMode: BattleManager._connectorTargetMode,
        //     target: BattleManager.actor()._connectorPreviewTarget
        //         ? BattleManager.actor()._connectorPreviewTarget.name()
        //         : null,
        //     sprite: sprite ? sprite._uiData : null
        // });
        if (!sprite || !this.isActionSelectable(sprite)) {
            console.log("CLICK: no selectable sprite");
            return;
        }
        // Equipment slot selection
        if (sprite._uiData.region === "equipmentSlots") {
            var slotId = sprite._uiData.slotId;
            BattleManager.ITB_UI.setSelectedEquipmentSlot(slotId);
            if (BattleManager.ITB_UI._actionMode !== "items") {
                this.showActionsCommand("items");
            } else {
                this.showActionsCommand("skills");
            }
            return;
        }
        // Special handling during connector target preselection.
        if (BattleManager._connectorTargetMode) {
            // Commands can be used without confirming a target.
            if (sprite._uiData.region === "commands") {
                var command = sprite._uiData.command;
                // These commands are not relevant during target preselection.
                if (!command || command.id === "undo" || command.id === "finish") {
                    return;
                }
                this.updateMouseSelection(sprite);
                this.onCommandSelected(command);
                return;
            }
            if (sprite._uiData.region !== "actions") return;
            // An unavailable action may still be inspected when Preview is on,
            // but it must not trigger target confirmation.
            //if (BattleManager.ITB_UI.isActionUnavailable(sprite._uiData)) {
            //    this.updateMouseSelection(sprite);
            //    return;
            //}
            var scene = SceneManager._scene;
            var targetWindow = scene.connectorTargetWindow();
            if (!targetWindow) return;
            var target = targetWindow === scene._actorWindow
                ? targetWindow.actor()
                : targetWindow.enemy();
            if (!target) return;
            // Store only the coordinates needed to restore the preview.
            // This is separate from the normal selection and confirmation flow.
            /* this._pendingActionPreview = {
                region: sprite._uiData.region,
                row: sprite._uiData.row,
                column: sprite._uiData.column
            }; */
            // Confirm the currently highlighted target using the existing handler.
            if (targetWindow === scene._actorWindow) {
                scene.onActorOk();
            } else {
                scene.onEnemyOk();
            }
            this._pendingCommand = null;
            return;
        }
        // Commands: single-click selection
        if (sprite._uiData.region === "commands") {
            this.updateMouseSelection(sprite);
            this.onCommandSelected(sprite._uiData.command);
            return;
        }
        // Actions: first click highlights/previews, second click confirms
        var hovered = this.currentSelectionSprite();
        if (sprite !== hovered) {
            this.updateMouseSelection(sprite);
            return;
        }
        this.onActionSelected(sprite._uiData.action);
    };

    //==========================================================================
    // Window_Preview
    //==========================================================================

    var Equipment_WP_drawScope = Window_Preview.prototype.drawScope;
    Window_Preview.prototype.drawScope = function() {
        if (this._data && this._data.equipmentAction === "equip") {
            var equipSkill = itbEquipSkill();
            if (!equipSkill) return;
            var originalItem = this._item;
            this._item = {scope: equipSkill.scope};
            Equipment_WP_drawScope.call(this);
            this._item = originalItem;
        } else {
            Equipment_WP_drawScope.call(this);
        }
    };

})();