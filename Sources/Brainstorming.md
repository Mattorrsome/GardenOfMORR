#Spec
Want to create a website with two projects. React frontend. Asp.net web api backend.
latest version of both. must fit latest good practices.

styles - consider scope and give suggestions.

Considering a sql db store store book rule data. lots of read operations. rarely write. SQLite maybe?
Json or text db to store created characters. load and write. json object should have reference to id of sql data.
so if weapon swapped, data is updated correctly. mostly this is for front end display.

Goals:
This website is to make NPCs, monsters and player characters for Warhammer Fantasy Roleplaying Second Edition. An out of print Tabletop Roleplaying Game.
the site will have 4 main sections:

- A NPC maker section. should be able to make from scratch like pcs. from npcs stats or from bestiary stats. as described in the rule book. vampire section should be toggable as something different.

- A encounter running section where you add the created or loaded npcs or monsters in a group display. You should be able to make rolls of skills, weapons damage etc. and mark wounds. roll damage location and critical hits. any needed rolls for spells etc.

- A Career Viewer where you can see all basic and advanced careers and a way of graphing the exits and entries.
A Character Builder for player characters. this should allow for exporting to pdf or MD in someway.

- updates to the base way that npc are displayed in the book: stats just give names of skills talents and special abilites, also weapons.
we would like to give more useful information. like a short descripton of skills and talents and weapon stats.
known spells with short description.

Want NPC maker section first. other sections can be added later.

Also there needs to be a record of how much characteristics from  Main Profile Characteristics and secondary Secondary Profile Characteristics have been improved from the base. as per spending exp in ther rulebook.

See if possible to calculate slaughter margin.

may add new careers form other rulebooks, also lores of magic, equipment etc. so backend need to take that into account for data storage.

All content should be toggable by book.


Randomisiation for pc(npc) creation should be possible as per rules in WFRPCore. 
Add sex random determinator: 0-50 male. 51-100 female.
Random Race table - 01–70: Human, 71–80: Halfling, 81–95: Dwarf, 96-00: Wood Elf

#Brainstorming


Dice:
percentile die and roll is between 1-100
other dice used are 1d10

many bonus say things like  +10% or -20% that means you add or minus the numerical value to the attribute or characteric.
+1d10% means you generate a random number between 1-10 and add it to the attribute or characteric

Current used books:

(WFRPCore) WFRP Core book
(NDM) Night's Dark Masters
(OWB) Old World Bestiary

Future possible books:
(AoM) Ashes of Middenheim 
(RoS) Realms of Sorcery
(BotD) Barony of the Damned 
(RC) Renegade Crowns
(CotHR) Children of the Horned Rat 
(SoE) Shades of Empire
(SH) Sigmar’s Heirs
(FoN) Forges of Nuln 
(SoA) Spires of Altdorf
(KotG) Knights of the Grail 
(TiT) Terror in Talabheim
(ToC) Tome of Corruption
(ToS) Tome of Salvation
(RotIQ) Realm of the Ice Queen 
(WC) Warhammer Companion

careers, talents, equipment, magical lores, spells, npcs and monsters should have list of source book using code ie. WFRPCore
source books table should contain id, description, and code.
we should be able to show hide via source books.

for bestiary entries:
the entries that have *special rule:* See xxx for rules. eg.*Blood Drain:* See Blood Dragon Vampire for rules. These should be unified to a single reference point.
the json return should supply the rule not a reference.

Mutation Table:
All reference to the mutation table should us "Table 2-1: Expanded Chaos Mutations" instead of "Table 11-1: Chaos Mutations"

Lores of Magic:
Make note that Dark Lores, Lore of Nagash and Lore of Spirits are Monster / Npc only.

Must be dynamic enough to account for additional material important from more sourcebooks.