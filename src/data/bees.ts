// Auto-generated from BSS Tools data (Dec 2026 Hive Combos update)
export type Rarity = "Common" | "Rare" | "Epic" | "Legendary" | "Mythic" | "Event";
export type BeeColor = "None" | "Blue" | "Red";
export interface Bee { id: string; ru: string; rarity: Rarity; rarityRu: string; color: BeeColor; colorRu: string; giftedDesc: string; abilities: string[]; }
const BEES_DATA = [
  {"id": "Basic", "ru": "Базовая", "rarity": "Common", "rarityRu": "Обычная", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.2 Pollen", "abilities": []},
  {"id": "Bomber", "ru": "Бомбер", "rarity": "Rare", "rarityRu": "Редкая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.1 Bomb Pollen", "abilities": ["Buzz Bomb"]},
  {"id": "Brave", "ru": "Храбрая", "rarity": "Rare", "rarityRu": "Редкая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+1 Bee Attack", "abilities": []},
  {"id": "Bumble", "ru": "Шмель", "rarity": "Rare", "rarityRu": "Редкая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "x1.1 Capacity", "abilities": ["Blue Bomb"]},
  {"id": "Cool", "ru": "Крутая", "rarity": "Rare", "rarityRu": "Редкая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "x1.1 Blue Pollen", "abilities": ["Blue Boost"]},
  {"id": "Hasty", "ru": "Спешащая", "rarity": "Rare", "rarityRu": "Редкая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+15% Player Movespeed", "abilities": ["Haste"]},
  {"id": "Looker", "ru": "Зевака", "rarity": "Rare", "rarityRu": "Редкая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+25% Critical Power", "abilities": ["Focus"]},
  {"id": "Rad", "ru": "Клёвая", "rarity": "Rare", "rarityRu": "Редкая", "color": "Red", "colorRu": "Красная", "giftedDesc": "x1.1 Red Pollen", "abilities": ["Red Boost"]},
  {"id": "Rascal", "ru": "Озорная", "rarity": "Rare", "rarityRu": "Редкая", "color": "Red", "colorRu": "Красная", "giftedDesc": "x1.25 Red Bomb Pollen", "abilities": ["Red Bomb"]},
  {"id": "Stubborn", "ru": "Упрямая", "rarity": "Rare", "rarityRu": "Редкая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+15% Ability Token Lifespan", "abilities": ["Pollen Mark"]},
  {"id": "Bubble", "ru": "Пузырьковая", "rarity": "Epic", "rarityRu": "Эпическая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "x1.25 Bubble Pollen", "abilities": ["Blue Bomb"]},
  {"id": "Bucko", "ru": "Забияка", "rarity": "Epic", "rarityRu": "Эпическая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "+20% Blue Field Capacity", "abilities": ["Blue Boost"]},
  {"id": "Commander", "ru": "Командир", "rarity": "Epic", "rarityRu": "Эпическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+3% Critical Chance", "abilities": ["Focus", "Buzz Bomb"]},
  {"id": "Demo", "ru": "Демо", "rarity": "Epic", "rarityRu": "Эпическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.25 Buzz Bomb Pollen", "abilities": ["Buzz Bomb+"]},
  {"id": "Exhausted", "ru": "Измотанная", "rarity": "Epic", "rarityRu": "Эпическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+20% White Field Capacity", "abilities": ["Buzz Bomb", "Token Link"]},
  {"id": "Fire", "ru": "Огненная", "rarity": "Epic", "rarityRu": "Эпическая", "color": "Red", "colorRu": "Красная", "giftedDesc": "x1.25 Flame Pollen", "abilities": ["Red Bomb+"]},
  {"id": "Frosty", "ru": "Морозная", "rarity": "Epic", "rarityRu": "Эпическая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "x1.25 Blue Bomb Pollen", "abilities": ["Blue Boost", "Blue Bomb+"]},
  {"id": "Honey", "ru": "Медовая", "rarity": "Epic", "rarityRu": "Эпическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.5 Honey From Tokens", "abilities": ["Honey Gift", "Honey Mark"]},
  {"id": "Rage", "ru": "Ярость", "rarity": "Epic", "rarityRu": "Эпическая", "color": "Red", "colorRu": "Красная", "giftedDesc": "+10% Bee Attack", "abilities": ["Rage", "Token Link"]},
  {"id": "Riley", "ru": "Райли", "rarity": "Epic", "rarityRu": "Эпическая", "color": "Red", "colorRu": "Красная", "giftedDesc": "+20% Red Field Capacity", "abilities": ["Red Boost"]},
  {"id": "Shocked", "ru": "Шокированная", "rarity": "Epic", "rarityRu": "Эпическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.1 White Pollen", "abilities": ["Haste", "Token Link"]},
  {"id": "Baby", "ru": "Малышка", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+25% Loot Luck", "abilities": ["Baby Love"]},
  {"id": "Carpenter", "ru": "Плотник", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.25 Tool Pollen", "abilities": ["Honey Mark+", "Pollen Mark"]},
  {"id": "Demon", "ru": "Демон", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "Red", "colorRu": "Красная", "giftedDesc": "+20% Instant Bomb Conversion", "abilities": ["Red Bomb", "Red Bomb+"]},
  {"id": "Diamond", "ru": "Алмазная", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "x1.2 Convert Rate", "abilities": ["Blue Boost", "Honey Gift+"]},
  {"id": "Lion", "ru": "Лев", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+5% Gifted Bee Pollen", "abilities": ["Buzz Bomb+"]},
  {"id": "Music", "ru": "Музыкальная", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+25% Pollen From Bee Gathering", "abilities": ["Melody", "Focus", "Token Link"]},
  {"id": "Ninja", "ru": "Ниндзя", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "+5% Bee Movespeed", "abilities": ["Haste", "Blue Bomb+"]},
  {"id": "Shy", "ru": "Скромная", "rarity": "Legendary", "rarityRu": "Легендарная", "color": "Red", "colorRu": "Красная", "giftedDesc": "+5% Bee Ability Pollen", "abilities": ["Red Boost", "Red Bomb"]},
  {"id": "Buoyant", "ru": "Плавучая", "rarity": "Mythic", "rarityRu": "Мифическая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "x1.2 Capacity", "abilities": ["Blue Bomb", "Inflate Balloons", "Surprise Party"]},
  {"id": "Fuzzy", "ru": "Пушистая", "rarity": "Mythic", "rarityRu": "Мифическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "x1.1 Bomb Power", "abilities": ["Fuzz Bombs", "Buzz Bomb+", "Pollen Haze"]},
  {"id": "Precise", "ru": "Точная", "rarity": "Mythic", "rarityRu": "Мифическая", "color": "Red", "colorRu": "Красная", "giftedDesc": "+3% Super-Crit Chance", "abilities": ["Target Practice"]},
  {"id": "Spicy", "ru": "Пряная", "rarity": "Mythic", "rarityRu": "Мифическая", "color": "Red", "colorRu": "Красная", "giftedDesc": "+25% Flame Duration", "abilities": ["Inferno", "Rage", "Flame Fuel"]},
  {"id": "Tadpole", "ru": "Головастик", "rarity": "Mythic", "rarityRu": "Мифическая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "+25% Bubble Duration", "abilities": ["Blue Boost", "Summon Frog", "Baby Love"]},
  {"id": "Vector", "ru": "Вектор", "rarity": "Mythic", "rarityRu": "Мифическая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+15% Mark Duration", "abilities": ["Pollen Mark+", "Triangulate", "Mark Surge"]},
  {"id": "Bear", "ru": "Медведь", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+10% Pollen", "abilities": ["Bear Morph"]},
  {"id": "Cobalt", "ru": "Кобальт", "rarity": "Event", "rarityRu": "Ивентовая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "+15% Instant Blue Conversion", "abilities": ["Blue Pulse", "Blue Bomb Sync"]},
  {"id": "Crimson", "ru": "Багровая", "rarity": "Event", "rarityRu": "Ивентовая", "color": "Red", "colorRu": "Красная", "giftedDesc": "+15% Instant Red Conversion", "abilities": ["Red Pulse", "Red Bomb Sync"]},
  {"id": "Digital", "ru": "Цифровая", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+1% Ability Duplication Chance", "abilities": ["Glitch", "Mind Hack", "Map Corruption"]},
  {"id": "Festive", "ru": "Праздничная", "rarity": "Event", "rarityRu": "Ивентовая", "color": "Red", "colorRu": "Красная", "giftedDesc": "x1.25 Convert Rate at Hive", "abilities": ["Festive Gift", "Honey Mark", "Red Bomb+"]},
  {"id": "Gummy", "ru": "Мармеладная", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+5% Honey Per Pollen", "abilities": ["Gumdrop Barrage", "Glob"]},
  {"id": "Photon", "ru": "Фотон", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+5% Instant Conversion", "abilities": ["Beamstorm", "Haste"]},
  {"id": "Puppy", "ru": "Щенок", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+20% Bond From Treats", "abilities": ["Fetch", "Puppy Love"]},
  {"id": "Tabby", "ru": "Табби", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+50% Critical Power", "abilities": ["Scratch", "Tabby Love"]},
  {"id": "Vicious", "ru": "Злобная", "rarity": "Event", "rarityRu": "Ивентовая", "color": "Blue", "colorRu": "Синяя", "giftedDesc": "-15% Monster Respawn Times", "abilities": ["Impale", "Blue Bomb+"]},
  {"id": "Windy", "ru": "Ветреная", "rarity": "Event", "rarityRu": "Ивентовая", "color": "None", "colorRu": "Бесцветная", "giftedDesc": "+15% Instant White Conversion, x2 Boosts From Clouds", "abilities": ["White Boost", "Rain Cloud", "Tornado"]},
] as const satisfies readonly Bee[];

/** Union of all bee ids, derived from BEES_DATA (no hand-maintained duplicate list). */
export type BeeId = (typeof BEES_DATA)[number]['id'];

/** Widened to readonly Bee[] so consumers keep string-typed ids and cannot mutate the table. */
export const BEES: readonly Bee[] = BEES_DATA;

/**
 * Null-prototype lookup maps: inherited keys such as "constructor" or
 * "__proto__" never resolve to Object.prototype members.
 */
export const BEE_BY_ID: Readonly<Record<string, Bee>> = Object.assign(
  Object.create(null) as Record<string, Bee>,
  Object.fromEntries(BEES.map(b => [b.id, b])),
);

export interface MutationGroup { id: string; ru: string; en: string; short: string; }
const MUTATION_GROUPS_DATA = [
  {"id": "Convert Rate", "ru": "Скорость конвертации", "en": "Convert Rate", "short": "CVT"},
  {"id": "Attack", "ru": "Атака", "en": "Attack", "short": "ATK"},
  {"id": "Gather Amount", "ru": "Сбор", "en": "Gather Amount", "short": "GTH"},
  {"id": "Energy", "ru": "Энергия", "en": "Energy", "short": "ENR"},
  {"id": "Instant Conversion", "ru": "Мгновенная конвертация", "en": "Instant Conversion", "short": "INS"},
  {"id": "Movespeed", "ru": "Скорость передвижения", "en": "Movespeed", "short": "SPD"},
  {"id": "Critical Chance", "ru": "Шанс крита", "en": "Critical Chance", "short": "CRT"},
  {"id": "Ability Rate", "ru": "Скорость способностей", "en": "Ability Rate", "short": "ABL"},
] as const satisfies readonly MutationGroup[];

/** Union of all mutation group ids, derived from MUTATION_GROUPS_DATA. */
export type MutationId = (typeof MUTATION_GROUPS_DATA)[number]['id'];

export const MUTATION_GROUPS: readonly MutationGroup[] = MUTATION_GROUPS_DATA;

export const MUTATION_BY_ID: Readonly<Record<string, MutationGroup>> = Object.assign(
  Object.create(null) as Record<string, MutationGroup>,
  Object.fromEntries(MUTATION_GROUPS.map(m => [m.id, m])),
);

/** Prototype-safe lookup helpers — prefer these over raw map indexing. */
export function lookupBee(id: string): Bee | undefined {
  return Object.hasOwn(BEE_BY_ID, id) ? BEE_BY_ID[id] : undefined;
}

export function lookupMutation(id: string): MutationGroup | undefined {
  return Object.hasOwn(MUTATION_BY_ID, id) ? MUTATION_BY_ID[id] : undefined;
}

export function isBeeId(id: string): id is BeeId {
  return Object.hasOwn(BEE_BY_ID, id);
}

export function isMutationId(id: string): id is MutationId {
  return Object.hasOwn(MUTATION_BY_ID, id);
}

export const RARITY_ORDER: Rarity[] = ["Common","Rare","Epic","Legendary","Mythic","Event"];
