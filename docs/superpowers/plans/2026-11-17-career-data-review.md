# Career data review — race limits and trapping links (for approval before any seed edit)

For plan 1 of `docs/superpowers/specs/2026-11-17-advancement-design.md` (decided 19, 21; goals 16, 17).
Nothing in `data/seed/` changes until this file is approved. Edits are made to the committed seed
files only — never by re-running ingest.

## 1. Race limits

`raceRestriction` today comes from Table 2-5 (the random **starting** career table): a `—` in a race's
column. Starting-career lists already read Table 2-5 directly (`NpcStepOptions.cs:90-92`), so the field
is used for nothing but display. Only nine careers state a limit in their own note:

| Career | Type | `raceRestriction` today (Table 2-5) | Note | Proposed entry limit |
|---|---|---|---|---|
| envoy | Basic | wood-elf | Only Elves can enter this career. | wood-elf |
| fieldwarden | Basic | halfling | Only Halflings can enter this career. | halfling |
| hedge-wizard | Basic | human | Halflings and Dwarfs may not enter this career. | human, wood-elf |
| kithband-warrior | Basic | wood-elf | Only Elves of woodland origin can enter this career. | wood-elf |
| runebearer | Basic | dwarf | Only Dwarfs can enter this career. | dwarf |
| troll-slayer | Basic | dwarf | Only Dwarfs can join this career. … | dwarf |
| daemon-slayer | Advanced | — | Only Dwarfs can enter this career. You must have slain a Daemon of note … | dwarf |
| ghost-strider | Advanced | — | Only Elves can enter this career. | wood-elf |
| giant-slayer | Advanced | — | Only Dwarfs can enter this career. You must have slain a Giant … | dwarf |

Not limits: shieldbreaker ("Only Dwarfs can have Shieldbreaker as a **Starting** Career" — Table 2-5
already covers it), journeyman-wizard and master-wizard (licence fees). The 44 other careers with a
Table 2-5 value (e.g. agitator: dwarf, halfling, human; bailiff: human) carry no note.

## 2. Trapping links

Each career (and creature career) trapping option gains the items it links to. "Kept as text" is
added to the character as a text trapping alongside the linked items, so nothing printed is lost.
Weapons and armour are Common craftsmanship unless shown. An option with no links stays text, as today.

## Linked (165 texts, 314 options)

| Career text | Uses | Links to | Kept as text |
|---|---|---|---|
| 2 Animal Traps | 1 | gin-trap ×2 |  |
| 2 Sacks | 1 | sack ×2 |  |
| 2 Sets of Best Craftsmanship Noble’s Garb | 1 | noble-s-garb ×2 |  |
| 2 sets of Good Clothing | 1 | good ×2 |  |
| 2 Throwing Axes/ Hammer | 1 | weapon throwing-axe-hammer | Second Throwing Axe/Hammer |
| 2 Torches | 1 | torch ×2 |  |
| 3 Sacks | 1 | sack ×3 |  |
| 3 sets of manacles | 1 | manacles ×3 |  |
| 3 Throwing Daggers/Stars | 1 | weapon throwing-dagger-star | 2 more Throwing Daggers/Stars |
| 3 Torches | 1 | torch ×3 |  |
| 4 Animal Traps | 1 | gin-trap ×4 |  |
| 4 sets of Best Craftsmanship Clothes | 1 | best ×4 |  |
| 4 Sets of Noble’s Garb | 1 | noble-s-garb ×4 |  |
| 4 Throwing Knives | 1 | weapon throwing-dagger-star | 3 more Throwing Knives |
| 4 Throwing Knives/Stars | 1 | weapon throwing-dagger-star | 3 more Throwing Knives/Stars |
| 5 knives | 1 | weapon dagger | 4 more Knives |
| 6 sets of Common Clothes | 1 | common ×6 |  |
| 6 Spikes | 1 | spike ×6 |  |
| A Pair of Candles | 1 | candle-tallow ×2 |  |
| Abacus | 1 | abacus |  |
| Any one: Bola | 1 | weapon bola |  |
| Back Pack | 1 | backpack |  |
| Backpack | 1 | backpack |  |
| Best Clothing | 1 | best |  |
| Best Craftsmanship Clothing | 1 | best |  |
| Best Craftsmanship Hand Weapon | 2 | weapon hand-weapon (Best) |  |
| Best Craftsmanship Leather Jack | 1 | armour leather-jack (Best) |  |
| Best Craftsmanship Lock Picks | 1 | lock-picks |  |
| Best Craftsmanship Noble’s Garb | 1 | noble-s-garb |  |
| Best Craftsmanship Rapier | 1 | weapon rapier (Best) |  |
| Blunderbuss (10 shots) | 2 | weapon blunderbuss | Powder and Ammunition for 10 Shots |
| Bottle of Common Wine | 1 | wine-common |  |
| Bottle of Good Craftsmanship Spirits | 1 | spirits-bottle |  |
| Bottle of Good Craftsmenship Spirits | 2 | spirits-bottle |  |
| Bottle of Poor Craftsmenship Spirits | 1 | spirits-bottle |  |
| Bottle of Spirits | 1 | spirits-bottle |  |
| Bow | 4 | weapon bow |  |
| Bow (10 Arrows) | 2 | weapon bow | 10 Arrows |
| Bow with 10 Arrows | 1 | weapon bow | 10 Arrows |
| Buckler | 4 | weapon buckler |  |
| Chest | 1 | chest |  |
| Cloak | 1 | cloak |  |
| Crossbow | 1 | weapon crossbow |  |
| Crossbow (10 Bolts) | 1 | weapon crossbow | 10 Bolts |
| Crossbow (10 shots) | 1 | weapon crossbow | 10 Bolts |
| Crossbow and 10 Bolts | 1 | weapon crossbow | 10 Bolts |
| Crossbow pistol with 10 bolts | 1 | weapon crossbow-pistol | 10 Bolts |
| Crossbow Pistol with 10 bolts | 1 | weapon crossbow-pistol | 10 Bolts |
| Crossbow Pistol with 10 Bolts | 1 | weapon crossbow-pistol | 10 Bolts |
| Crossbow with 10 arrows | 1 | weapon crossbow | 10 Bolts |
| Crossbow with 10 Arrows | 3 | weapon crossbow | 10 Bolts |
| Crossbow with 10 bolts | 2 | weapon crossbow | 10 Bolts |
| Crossbow with 10 Bolts | 1 | weapon crossbow | 10 Bolts |
| Crowbar | 1 | crowbar |  |
| Deck of Cards | 1 | deck-of-cards |  |
| Demilance | 1 | weapon demilance |  |
| Destrier with Saddle and Harness | 3 | saddle, harness | Destrier |
| Disguise Kit | 1 | disguise-kit |  |
| Elfbow (10 Arrows) | 1 | weapon elfbow | 10 Arrows |
| Elfbow with 10 Arrows | 1 | weapon elfbow | 10 Arrows |
| Entertainer’s Garb | 1 | costume-entertainer |  |
| Firearm with ammunition for 10 shots | 1 | weapon firearm | Powder and Ammunition for 10 Shots |
| Fish Hook and Line | 1 | fish-hook-and-line |  |
| Flail | 8 | weapon flail |  |
| Foil | 5 | weapon foil |  |
| Good Clothing | 1 | good |  |
| Good Quality Clothing | 1 | good |  |
| Grappling Hook | 4 | grappling-hook |  |
| Great Weapon | 8 | weapon great-weapon |  |
| Great Weapon (Halberd) | 1 | weapon halberd |  |
| Great Weapon (Two-handed Axe) | 2 | weapon great-weapon |  |
| Great Weapon (Two-handed Pick) | 1 | weapon great-weapon |  |
| Halberd | 1 | weapon halberd |  |
| Hand Weapon | 1 | weapon hand-weapon |  |
| Hand Weapon (Hatchet) | 1 | weapon hand-weapon |  |
| Hat | 1 | hat-simple |  |
| Heavy Armour (Best Craftsmanship Full Plate Armour) | 1 | armour full-plate-armour (Best) |  |
| Heavy Armour (Full Plate Armour) | 2 | armour full-plate-armour |  |
| Hood | 2 | hood-or-mask |  |
| Horse with Saddle and Harness | 3 | saddle, harness | Horse |
| Illuminated Book | 1 | book-illuminated |  |
| Instrument | 2 | instrument |  |
| Instrument (Coach Horn) | 1 | instrument |  |
| Kettle | 1 | kettle |  |
| Knife | 1 | weapon dagger |  |
| Knuckle-duster | 1 | weapon gauntlet-knuckle-duster |  |
| Knuckle-dusters | 3 | weapon gauntlet-knuckle-duster |  |
| Lance | 2 | weapon lance |  |
| Lantern | 4 | lantern |  |
| Lantern and Pole | 1 | lantern | Pole |
| Leather Flask | 1 | flask-leather |  |
| Leather Jerkin | 1 | armour leather-jerkin |  |
| Light Armour (Best Craftsmanship Full Leather Armour) | 1 | armour full-leather-armour (Best) |  |
| Light Armour (Full Leather Armour) | 1 | armour full-leather-armour |  |
| Light Armour (Leather Jack and Leather Skullcap) | 3 | armour leather-jack, armour leather-skullcap |  |
| Light Armour (Leather Jack) | 19 | armour leather-jack |  |
| Light Armour (Leather Jerkin and Leather Skullcap) | 1 | armour leather-jerkin, armour leather-skullcap |  |
| Light Armour (Leather Jerkin) | 7 | armour leather-jerkin |  |
| Light Warhorse with Saddle and Harness (or Pony for Halfling) | 1 | saddle, harness | Light Warhorse (or Pony for Halfling) |
| Lock picks | 1 | lock-picks |  |
| Lock Picks | 1 | lock-picks |  |
| Longbow | 1 | weapon longbow |  |
| Longbow with 10 Arrows | 1 | weapon longbow | 10 Arrows |
| Main Gauche | 4 | weapon main-gauche |  |
| Manacles | 1 | manacles |  |
| Map Case | 1 | case-map-or-scroll |  |
| Mask | 1 | hood-or-mask |  |
| Medium Armour (Full Mail Armour) | 5 | armour full-mail-armour |  |
| Medium Armour (Mail Coat, Leather Jack and Leather Leggings) | 1 | armour mail-coat, armour leather-jack, armour leather-leggings |  |
| Medium Armour (Mail Coat, Leather Jack, and Leather Leggings) | 1 | armour mail-coat, armour leather-jack, armour leather-leggings |  |
| Medium Armour (Mail Shirt and Leather Jack) | 9 | armour mail-shirt, armour leather-jack |  |
| Medium Armour (Mail Shirt and Leather Jerkin) | 2 | armour mail-shirt, armour leather-jerkin |  |
| Medium Armour (Mail Shirt, Mail Coif, Leather Jack) | 1 | armour mail-shirt, armour mail-coif, armour leather-jack |  |
| Medium Armour (Sleeved Mail Shirt and Leather Jack) | 1 | armour sleeved-mail-shirt, armour leather-jack |  |
| Mirror | 1 | mirror |  |
| Morning Star | 3 | weapon morning-star |  |
| Musical Instrument (Lute or Mandolin) | 1 | instrument |  |
| Noble’s Garb | 3 | noble-s-garb |  |
| One Bottle of Poor Craftsmenship Spirits | 1 | spirits-bottle |  |
| One set of Best Craftsmanship Clothing | 1 | best |  |
| One set of Best Craftsmenship Clothing | 1 | best |  |
| One Set of Good Clothing | 1 | good |  |
| One set of Good Craftsmanship Clothes | 1 | good |  |
| One Set of Good Craftsmanship Clothing | 1 | good |  |
| One Set of Good Craftsmenship Clothing | 1 | good |  |
| Pair of Pistols with Ammunition and Gunpowder for 20 Shots | 1 | weapon pistol | Second Pistol; Powder and Ammunition for 20 Shots |
| Pair of Pistols with Powder and Ammunition for 20 Shots | 1 | weapon pistol | Second Pistol; Powder and Ammunition for 20 Shots |
| Pewter Tankard | 1 | tankard-pewter |  |
| Pick | 2 | pick |  |
| Pistol with 10 Firearm Balls and Gunpowder | 1 | weapon pistol | Powder and Ammunition for 10 Shots |
| Pistol with Powder and Ammunition for 10 Shots | 1 | weapon pistol | Powder and Ammunition for 10 Shots |
| Pony with Saddle and Harness | 1 | saddle, harness | Pony |
| Pouch | 1 | pouch |  |
| Printed Book | 1 | book-printed |  |
| Purse | 2 | purse |  |
| Quarter Staff | 2 | weapon quarter-staff |  |
| Rapier | 5 | weapon rapier |  |
| Rations (1 week) | 1 | rations-per-week |  |
| Religious Symbol | 5 | religious-symbol |  |
| Repeater Crossbow with 10 Bolts | 1 | weapon repeater-crossbow | 10 Bolts |
| Riding Horse with saddle and harness | 1 | saddle, harness | Riding Horse |
| Riding Horse with Saddle and Harness | 5 | saddle, harness | Riding Horse |
| Robes | 2 | robes |  |
| Row Boat | 1 | boat-rowing |  |
| Rowing Boat | 1 | boat-rowing |  |
| Sack | 3 | sack |  |
| Shield | 19 | weapon shield |  |
| Sling | 1 | weapon sling |  |
| Sling with Ammunition | 2 | weapon sling | Sling Ammunition |
| Spade | 3 | spade |  |
| Spear | 1 | weapon spear-melee |  |
| Storm Lantern | 2 | lantern-storm |  |
| Sword-breaker | 2 | weapon sword-breaker |  |
| Tankard | 1 | tankard-wooden |  |
| Telescope | 1 | telescope |  |
| Tent | 2 | tent |  |
| Throwing Axes | 1 | weapon throwing-axe-hammer |  |
| Throwing Knives | 1 | weapon throwing-dagger-star |  |
| Tinderbox | 2 | tinderbox |  |
| Two sets of Best Craftsmanship Clothing | 1 | best ×2 |  |
| Two sets of Best Craftsmenship Clothing | 1 | best ×2 |  |
| Two-handed Weapon | 1 | weapon great-weapon |  |
| Uniform | 5 | uniform |  |
| Whip | 1 | weapon whip |  |
| Writing Kit | 9 | writing-kit |  |

## Stays text (94 texts, 132 options)

| Career text | Uses | Why (when not obvious) |
|---|---|---|
| 1 | 1 | seed defect: the text is just "1" |
| 1 dose of Poison (any) | 1 |  |
| 1 Magical Item | 1 |  |
| 1,000 gc | 1 |  |
| 1,000 gc in coin | 1 |  |
| 1,000 gc in coin and trade goods | 1 |  |
| 1,000 gc worth of Jewellery | 1 |  |
| 10 yards of Rope | 1 | the only rope item is 20 yards |
| 10 Yards of Rope | 11 | the only rope item is 20 yards |
| 100 gc | 3 |  |
| 12 Grimoires | 1 |  |
| 15 gc | 1 |  |
| 1d10 gc | 4 |  |
| 1d10 Trusted Followers | 1 |  |
| 25 gc | 1 |  |
| 2d10 Fanatical Devotees | 1 |  |
| 2d10 leaflets | 1 |  |
| 3 Magical Items | 1 |  |
| 4 bottles of variously coloured powder | 1 |  |
| 4 bottles of variously coloured water | 1 |  |
| 4 Healing Draughts | 1 |  |
| 4 Homing Pigeons | 1 |  |
| 4 Stakes | 1 |  |
| 5 matches | 1 |  |
| 50 gc | 1 |  |
| 500 gc | 1 |  |
| 6 Maps | 1 |  |
| 6 Maps and Charts | 1 |  |
| Ambition beyond Possibility | 1 |  |
| Antitoxin Kit | 3 |  |
| Any Six Weapons (all of Best Craftsmanship) | 1 |  |
| Any two weapons | 1 |  |
| Army of Undead | 1 |  |
| Band of Outlaws | 1 |  |
| Best Craftsmanship Rope (10 yards) | 1 | the only rope item is 20 yards |
| Blessed Water | 1 |  |
| bolts | 1 |  |
| Bolts | 3 |  |
| Cart | 1 |  |
| Cologne | 2 |  |
| Control over the Fate of Kings and Empires | 1 |  |
| Costume | 1 | only an entertainer costume item exists |
| Criminal Organisation | 1 |  |
| Dice | 1 | no dice item |
| Draft Horse and Cart | 1 |  |
| Engineer’s Kit | 1 |  |
| Enormous Lair (Palace, Castle, Labyrinth, Stronghold, Tower, etc.) | 1 |  |
| Evil Laugh | 1 |  |
| Forged Document | 1 |  |
| Grimoire | 1 |  |
| Guild | 1 |  |
| Healing Draught | 5 |  |
| Inn | 1 |  |
| Jewellery worth 500 gc | 1 |  |
| Jewellery worth 6d10 gc | 1 |  |
| Lamp Oil | 6 | fuel, not a lamp |
| Lasso | 2 | no lasso item |
| Light Warhorse | 1 |  |
| Lucky Charm | 2 |  |
| Magic item | 1 |  |
| more Servants | 1 |  |
| Net | 4 | no net weapon item |
| Pamphlets | 1 |  |
| Perfume | 1 |  |
| Pole with 1d10 dead rats | 1 |  |
| Pony | 1 |  |
| Prayer Book | 1 | not the printed-book item |
| Pride beyond Hubris | 1 |  |
| Rampant Megalomania | 1 |  |
| Religious Relic | 3 |  |
| Riding Horse | 1 |  |
| Ship | 1 |  |
| Sizeable Lair (Keep, Manor House, Large Crypt, Citadel, Spire or similar) | 1 |  |
| Small but Vicious Dog | 1 |  |
| Three magic items | 1 |  |
| Throwing Knives/Axes | 1 | either of two weapons |
| Town House | 1 |  |
| trade goods | 1 |  |
| Trade Tools | 2 |  |
| Trade Tools (according to Trade) | 1 |  |
| Trade Tools (Apothecary) | 1 |  |
| Trade Tools (Barber-Surgeon) | 1 |  |
| Trade Tools (Engraver’s Kit) | 1 |  |
| Trade Tools (Medical Instruments) | 1 |  |
| Trade Tools (Navigator’s Instruments) | 1 |  |
| Two magic items | 1 |  |
| Two Textbooks corresponding to Knowledge Skills | 1 |  |
| Unit of Troops | 1 |  |
| Valet | 1 |  |
| Warband | 1 |  |
| Warehouse | 1 |  |
| Water Skin | 2 | no water-skin item |
| Wax | 1 | wax, not a candle |
| Wealth beyond Avarice | 1 |  |
