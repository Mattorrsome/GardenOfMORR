"""Authored test bonuses granted by talents and special rules
(docs/superpowers/specs/2026-11-03-skill-totals-design.md).

Hand-authored, never parsed from rule text: a bonus not in this table is not
granted. Each row targets exactly one skill (optionally narrowed to listed
specialisations) or one characteristic. ``condition`` is null for an
always-on bonus (folded into the skill's own total) and a short label for a
situational one (shown in the granting entry instead).
"""
from __future__ import annotations


def _skill(slug: str, bonus: int, condition: str | None = None, specialisations: list[str] | None = None) -> dict:
    return {"skillSlug": slug, "specialisations": specialisations, "characteristic": None,
            "bonus": bonus, "condition": condition}


def _char(key: str, bonus: int, condition: str) -> dict:
    return {"skillSlug": None, "specialisations": None, "characteristic": key, "bonus": bonus, "condition": condition}


_DWARFCRAFT_TRADES = ["Armourer", "Brewer", "Gem Cutter", "Gunsmith", "Miner", "Smith", "Stoneworker", "Weaponsmith"]
_MIMIC_PERFORMERS = ["Actor", "Clown", "Comedian", "Jester", "Storyteller"]

TEST_BONUSES: dict[str, list[dict]] = {
    # --- talents --------------------------------------------------------------
    "keen-senses": [_skill("perception", 20)],
    "menacing": [_skill("intimidate", 10), _skill("torture", 10)],
    "dealmaker": [_skill("evaluate", 10), _skill("haggle", 10)],
    "aethyric-attunement": [_skill("channelling", 10), _skill("magical-sense", 10)],
    "linguistics": [_skill("read-write", 10), _skill("speak-language", 10)],
    "seasoned-traveller": [_skill("common-knowledge", 10), _skill("speak-language", 10)],
    "orientation": [_skill("navigation", 10)],
    "super-numerate": [_skill("gamble", 10), _skill("navigation", 10), _skill("perception", 20, "estimation")],
    "surgery": [_skill("heal", 10)],
    "artistic": [_skill("trade", 20, specialisations=["Artist"]), _skill("evaluate", 10, "objects d'art")],
    "dwarfcraft": [_skill("trade", 10, specialisations=_DWARFCRAFT_TRADES)],
    "excellent-vision": [_skill("perception", 10, "sight"), _skill("lip-reading", 10)],
    "mimic": [_skill("performer", 10, specialisations=_MIMIC_PERFORMERS)],
    "rover": [_skill("concealment", 10, "rural"), _skill("silent-move", 10, "rural")],
    "alley-cat": [_skill("concealment", 10, "urban"), _skill("silent-move", 10, "urban")],
    "tunnel-rat": [_skill("concealment", 10, "underground"), _skill("silent-move", 10, "underground")],
    "acute-hearing": [_skill("perception", 20, "listening")],
    "etiquette": [_skill("charm", 10, "with nobility"), _skill("gossip", 10, "with nobility")],
    "streetwise": [_skill("charm", 10, "with the criminal underworld"), _skill("gossip", 10, "with the criminal underworld")],
    "trapfinder": [_skill("perception", 10, "traps"), _skill("pick-lock", 10, "traps")],
    "contortionist": [_skill("performer", 10, "relevant Performer tests"), _char("Ag", 20, "escaping bonds, squeezing through")],
    "schemer": [_skill("charm", 10, "intrigue"), _char("WP", 10, "resisting Charm")],
    "trick-riding": [_skill("ride", 10, "extreme circumstances")],
    "stout-hearted": [_char("WP", 10, "Fear, Terror, resisting Intimidate")],
    "resistance-to-chaos": [_char("WP", 10, "resisting magic and Chaos")],
    "resistance-to-magic": [_char("WP", 10, "resisting magic")],
    "resistance-to-poison": [_char("T", 10, "resisting poison")],
    "resistance-to-disease": [_char("T", 10, "resisting disease")],
    "street-fighting": [_char("WS", 10, "unarmed attacks")],
    "wrestling": [_char("WS", 10, "grappling")],
    "grudge-born-fury": [_char("WS", 5, "attacking Orcs, Goblins, Hobgoblins")],
    "fast-hands": [_char("WS", 20, "touch spells")],
    "focussed-strike": [_char("WS", 20, "aimed melee attack")],
    "sharpshooter": [_char("BS", 20, "aimed ranged attack")],
    "frenzy": [_char("S", 10, "frenzied"), _char("WP", 10, "frenzied"), _char("WS", -10, "frenzied"), _char("Int", -10, "frenzied")],
    # --- special rules --------------------------------------------------------
    "silent-as-the-beasts-of-the-woods": [_skill("silent-move", 20), _skill("concealment", 10)],
    "masters-of-the-lash": [_skill("animal-training", 20, "leading a pack"), _skill("command", 20, "leading a pack")],
    "night-goblins": [_char("WS", 5, "vs Dwarfs")],
    "storm-rage": [_char("S", 10, "after a lightning hit")],
    "of-shifting-aspect": [_char("T", 20, "Ash aspect"), _char("S", 20, "Oak aspect")],
    "magic-sink": [_char("WP", 30, "resisting spells")],
}
