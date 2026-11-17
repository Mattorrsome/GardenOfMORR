"""Shared fixture plumbing for the build-rulesdb tests.

Puts ``tools/build-rulesdb`` and ``tools/ingest`` on ``sys.path`` so test
modules can import ``build``, ``loader``, ``schema``, ``errors`` and
``assertions`` directly -- the same flat-script convention
``tools/ingest/tests/conftest.py`` already uses.
"""

from __future__ import annotations

import copy
import json
import sys
from pathlib import Path

_HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(_HERE.parent))
sys.path.insert(0, str(_HERE.parents[1] / "ingest"))

REPO_ROOT = _HERE.parents[2]
SCHEMA_DIR = REPO_ROOT / "data" / "schema"  # real, unedited -- never a test double


def write_seed_dir(tmp_path: Path, docs: dict[str, dict]) -> Path:
    """Writes one ``<family>.seed.json`` per doc under a fresh ``seed/``
    directory and returns it."""
    seed_dir = tmp_path / "seed"
    seed_dir.mkdir(parents=True, exist_ok=True)
    for family, doc in docs.items():
        (seed_dir / f"{family}.seed.json").write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
    return seed_dir


def synthetic_corpus() -> dict[str, dict]:
    """A small, fully self-consistent corpus covering every required
    family, deliberately including: a career's `skillSlug` reference
    (`outlaw` -> `gossip`), a career self-referencing `exits` edge resolved
    in the two-pass sense (`outlaw` -> `outlaw-chief`), the same for
    `creature_career` (`bandit-chief` -> `bandit-lord`), a `stat_block`
    `careerSlug` resolving against `career` (`johann-schmidt` -> `outlaw`)
    *and* one resolving against `creature_career`
    (`bandit-chief-stat` -> `bandit-chief`), a `random_table` entry's
    `resultRef` (-> `insanity`), and a `random_table` `supersededBy`
    self-reference resolved two-pass (`9-8` -> `9-9`)."""

    return {
        "source_book": {
            "family": "source_book",
            "rows": [
                {"slug": "wfrp-core", "code": "WFRPCore", "title": "WFRP Core", "description": None},
            ],
        },
        "race": {
            "family": "race",
            "rows": [
                {"slug": "human", "name": "Human", "sourceBook": "WFRPCore"},
            ],
        },
        "skill": {
            "family": "skill",
            "rows": [
                {
                    "slug": "gossip", "name": "Gossip", "characteristic": "Fel", "type": "Basic",
                    "description": "Gather rumours.", "isGrouped": False, "sourceBook": "WFRPCore",
                },
                {
                    "slug": "academic-knowledge", "name": "Academic Knowledge", "characteristic": "Int",
                    "type": "Advanced", "description": "Specialist lore.", "isGrouped": True,
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "talent": {
            "family": "talent",
            "rows": [
                {
                    "slug": "coolheaded", "name": "Coolheaded", "description": "Stay calm.", "maxTimes": None,
                    "isTrait": False, "hasUnextractedRules": False, "sourceBook": "WFRPCore",
                    "testBonuses": [
                        {"skillSlug": "gossip", "specialisations": None, "characteristic": None, "bonus": 20, "condition": None},
                    ],
                    "startingProfileBonus": [{"characteristic": "WP", "bonus": 5}],
                },
                {
                    "slug": "street-fighting", "name": "Street Fighting", "description": "Fight dirty.",
                    "maxTimes": 1, "isTrait": False, "hasUnextractedRules": False, "sourceBook": "WFRPCore",
                    "testBonuses": [],
                    "startingProfileBonus": [],
                },
            ],
        },
        "weapon_quality": {
            "family": "weapon_quality",
            "rows": [
                {"slug": "fast", "name": "Fast", "description": "Strikes first.", "sourceBook": "WFRPCore"},
            ],
        },
        "insanity": {
            "family": "insanity",
            "rows": [
                {"slug": "night-terrors", "name": "Night Terrors", "description": "Bad dreams.", "sourceBook": "WFRPCore"},
            ],
        },
        "blood_gift": {
            "family": "blood_gift",
            "rows": [
                {"slug": "blood-drain", "name": "Blood Drain", "text": "Drains blood.", "sourceBook": "WFRPCore"},
            ],
        },
        "lore": {
            "family": "lore",
            "rows": [
                {
                    "slug": "petty-magic", "name": "Petty Magic", "type": "Petty",
                    "loreSkill": {"skillSlug": "gossip", "specialisation": None},
                    "isNpcOnly": False, "sourceBook": "WFRPCore",
                },
            ],
        },
        "weapon": {
            "family": "weapon",
            "rows": [
                {
                    "slug": "hand-weapon", "name": "Hand Weapon", "class": "Melee", "cost": "1 GC",
                    "encumbrance": 0, "groupName": "Ordinary", "damageFormula": "SB", "range": None,
                    "reload": None, "availability": "Common", "twoHanded": False, "natural": False, "unarmed": False, "qualities": ["fast"], "specialRule": None,
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "armour": {
            "family": "armour",
            "rows": [
                {
                    "slug": "leather-jack", "name": "Leather Jack", "type": "Light", "cost": "10/-",
                    "encumbrance": 1, "locationsCovered": ["Body"], "armourPoints": 1, "availability": "Common",
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "trapping": {
            "family": "trapping",
            "rows": [
                {
                    "slug": "rope", "name": "Rope", "category": "Tools and Kits", "cost": "1/-",
                    "encumbrance": 0, "availability": "Common", "sourceBook": "WFRPCore",
                },
            ],
        },
        "spell": {
            "family": "spell",
            "rows": [
                {
                    "slug": "magic-dart", "loreSlug": "petty-magic", "name": "Magic Dart", "castingNumber": 3,
                    "castingTime": "Half action", "range": None, "target": None, "duration": None,
                    "ingredient": None, "ingredientBonus": None, "description": "A dart of magic.",
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "career": {
            "family": "career",
            "rows": [
                {
                    "slug": "outlaw", "name": "Outlaw", "type": "Basic", "description": "A bandit.",
                    "note": None, "raceRestriction": None, "requiresInsanity": False,
                    "advances": [{"stat": "WS", "value": 5}],
                    "skillOptions": [[{"skillSlug": "gossip", "specialisation": None}]],
                    "talentOptions": [
                        ["coolheaded", "street-fighting"],
                        [{"wildcardFamily": "lesser-magic", "count": 2}],
                    ],
                    "trappingOptions": [
                        [{"text": "Rope", "quantity": 1,
                          "items": [{"kind": "trapping", "slug": "rope", "quantity": 1, "craftsmanship": None}],
                          "remainder": None}],
                        [{"text": "Hand Weapon and Leather Jack with a Spare Strap", "quantity": None,
                          "items": [{"kind": "weapon", "slug": "hand-weapon", "quantity": 1, "craftsmanship": "Best"},
                                    {"kind": "armour", "slug": "leather-jack", "quantity": 1, "craftsmanship": "Common"}],
                          "remainder": "Spare Strap"},
                         {"text": "Guild licence", "quantity": None, "items": [], "remainder": None}],
                    ],
                    "exits": ["outlaw-chief"],
                    "sourceBook": "WFRPCore",
                },
                {
                    "slug": "outlaw-chief", "name": "Outlaw Chief", "type": "Advanced",
                    "description": "A bandit leader.", "note": None, "raceRestriction": ["human"],
                    "requiresInsanity": False,
                    "advances": [{"stat": "WS", "value": 10}],
                    "skillOptions": [], "talentOptions": [], "trappingOptions": [],
                    "exits": [],
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "creature_career": {
            "family": "creature_career",
            "rows": [
                {
                    "slug": "bandit-chief", "name": "Bandit Chief", "description": "Leads bandits.", "vampireOnly": False,
                    "advances": [{"stat": "WS", "value": 5}],
                    "skillOptions": [[{"skillSlug": "gossip", "specialisation": None}]],
                    "talentOptions": [], "trappingOptions": [],
                    "exits": ["bandit-lord"],
                    "sourceBook": "WFRPCore",
                },
                {
                    "slug": "bandit-lord", "name": "Bandit Lord", "description": "Leads bandit chiefs.", "vampireOnly": True,
                    "advances": [], "skillOptions": [], "talentOptions": [], "trappingOptions": [],
                    "exits": [],
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "random_table": {
            "family": "random_table",
            "rows": [
                {
                    "code": "WFRPCore:9-9", "name": "Test Table", "dieExpression": "1d100", "supersededBy": None,
                    "entries": [
                        {"columnKey": None, "rollMin": 1, "rollMax": 50, "result": "Night Terrors", "resultRef": "night-terrors"},
                        {"columnKey": None, "rollMin": 51, "rollMax": 100, "result": "Nothing", "resultRef": None},
                    ],
                    "sourceBook": "WFRPCore",
                },
                {
                    "code": "WFRPCore:9-8", "name": "Old Table", "dieExpression": None,
                    "supersededBy": "WFRPCore:9-9", "entries": [],
                    "sourceBook": "WFRPCore",
                },
            ],
        },
        "critical_effect": {
            "family": "critical_effect",
            "rows": [
                {"location": "Arm", "effectNumber": 1, "text": "Arm effect.", "isPermanent": False,
                 "sourceBook": "WFRPCore"},
            ],
        },
        "permanent_injury": {
            "family": "permanent_injury",
            "rows": [
                {"slug": "lost-hand", "name": "Lost Hand", "description": "Hand gone.", "sourceBook": "WFRPCore"},
            ],
        },
        "special_rule": {
            "family": "special_rule",
            "rows": [
                {
                    "slug": "terror", "name": "Terror", "text": "Causes fear.", "sourceBook": "WFRPCore",
                    "testBonuses": [
                        {"skillSlug": None, "specialisations": None, "characteristic": "WP", "bonus": -10, "condition": "terrified"},
                    ],
                },
            ],
        },
        "stat_block": {
            "family": "stat_block",
            "rows": [
                {
                    "slug": "johann-schmidt", "name": "Johann Schmidt", "kind": "Benchmark",
                    "description": None, "faction": None, "race": "human", "careerSlug": "outlaw",
                    "slaughterMarginPrinted": None, "slaughterMarginComputed": None,
                    "hitLocationTableCode": "WFRPCore:9-9",
                    "characteristics": {
                        "WS": 30, "BS": 30, "S": 30, "T": 30, "Ag": 30, "Int": 30, "WP": 30, "Fel": 30,
                        "A": 1, "W": 12, "SB": 3, "TB": 3, "M": 4, "Mag": 0, "IP": 0, "FP": 0,
                    },
                    "skills": [[{"skillSlug": "gossip", "specialisation": None, "mastery": 0}]],
                    "talents": [[{"talentSlug": "coolheaded", "parameter": None}]],
                    "weapons": [[{"weaponSlug": "hand-weapon", "quantity": None, "note": None, "damageFormula": None}]],
                    "armour": [{"armourText": "Leather Jack", "apHead": 0, "apArms": 0, "apBody": 1, "apLegs": 0}],
                    "trappings": [{"text": "Rope", "trappingSlug": "rope", "quantity": 1}],
                    "specialRules": ["terror"],
                    "lores": ["petty-magic"],
                    "spells": ["magic-dart"],
                    "sourceBook": "WFRPCore",
                },
                {
                    "slug": "bandit-chief-stat", "name": "Bandit Chief", "kind": "Creature",
                    "description": None, "faction": None, "race": None, "careerSlug": "bandit-chief",
                    "slaughterMarginPrinted": "Average", "slaughterMarginComputed": None,
                    "hitLocationTableCode": "WFRPCore:9-9",
                    "characteristics": {
                        "WS": 40, "BS": 30, "S": 35, "T": 35, "Ag": 30, "Int": None, "WP": 30, "Fel": None,
                        "A": 1, "W": 14, "SB": 3, "TB": 3, "M": 5, "Mag": 0, "IP": 0, "FP": 0,
                    },
                    "skills": [], "talents": [], "weapons": [], "armour": [], "trappings": [], "specialRules": [],
                    "lores": [], "spells": [],
                    "sourceBook": "WFRPCore",
                },
            ],
        },
    }


def deep_copy_corpus() -> dict[str, dict]:
    return copy.deepcopy(synthetic_corpus())
