/**
 * Typed EN/RU message catalog for HiveSwap.
 * English is the source language; RU must have the exact same key set.
 * Values mirror the phrasing previously used in inline t(ru, en) pairs.
 */

export const messages = {
  en: {
    // --------------------------------------------------------------- app
    'app.title': 'HiveSwap — minimum swaps for Hive Combos in Bee Swarm Simulator',
    'app.metaDescription': 'HiveSwap — swap planner for Bee Swarm Simulator: minimum Slot-Swapper uses for your target hive, 204 Hive Combos, screenshot and Natro Macro import.',
    'app.home': 'HiveSwap — home',
    'app.sections': 'Sections',
    'app.interfaceLanguage': 'Interface language',
    'app.offlineNote': 'works offline · data stays in browser',
    'app.eyebrow': 'Planner · Slot-Swapper',
    'app.hiveSizeAria': 'Number of hive slots',
    'app.sizeLabel': 'Hive slots',
    'app.starterHive': 'Starter hive (5 rows)',
    'app.maxHive': 'Max hive (10 rows)',
    'app.demo': 'Demo',
    'app.resetAll': 'Reset all',
    'app.currentEyebrow': 'Hive 1 · what you have now',
    'app.targetEyebrow': 'Hive 2 · what you want',
    'app.everythingCleared': 'Everything cleared',
    'app.currentHiveEmpty': 'The current hive is empty — fill it first',
    'app.hiveEmptyAddBees': 'The hive is empty — add some bees first',
    'app.fillCurrentFirst': 'Fill the current hive first — then we will show combos from your bees',
    // --------------------------------------------------------------- tab
    'tab.planner': 'Swap plan',
    'tab.combos': 'Combos',
    'tab.help': 'Help',
    // --------------------------------------------------------------- hive
    'hive.current': 'Current hive',
    'hive.target': 'Target hive',
    'hive.grid': 'Hive grid',
    'hive.slotLabel': 'Slot {n}',
    'hive.giftedBee': 'Gifted bee',
    'hive.allGifted': 'all gifted',
    'hive.fromScreenshot': 'From screenshot',
    'hive.fromScreenshotTitle': 'Upload a hive screenshot and recognize the bees',
    'hive.giftAll': 'Gift all',
    'hive.copyCurrent': 'Take from current',
    'hive.undo': 'Undo',
    'hive.clear': 'Clear the hive',
    'hive.noActiveCombos': 'No active combos',
    // --------------------------------------------------------------- tool
    'tool.paletteAndTools': 'Palette and tools',
    'tool.hiveEditor': 'Hive editor',
    'tool.tool': 'Tool',
    'tool.brush': 'Brush',
    'tool.select': 'Select',
    'tool.eraser': 'Eraser',
    'tool.eraserTitle': 'Eraser: click a cell to clear it',
    'tool.currentBrush': 'Current brush',
    'tool.brushGiftedTitle': 'The brush places gifted bees',
    'tool.mutationGroup': 'Mutation group for the brush',
    'tool.searchBee': 'Search bee',
    'tool.searchBeePlaceholder': 'Search bee: Vector, Precise, mythic…',
    'tool.selectedCell': 'Selected cell',
    'tool.emptyPickBee': 'empty — pick a bee in the palette',
    // --------------------------------------------------------------- action
    'action.close': 'Close',
    'action.cancel': 'Cancel',
    'action.clear': 'Clear',
    'action.copy': 'Copy',
    'action.reset': 'Reset',
    'action.resetFilters': 'Reset filters',
    'action.toTarget': 'To target',
    'action.editTarget': 'Edit target',
    'action.openCatalog': 'Open the combo catalog',
    'action.pasteFromClipboard': 'Paste from clipboard',
    // --------------------------------------------------------------- label
    'label.empty': 'empty',
    'label.gifted': 'Gifted',
    'label.giftedRequired': 'gifted required',
    'label.mutation': 'Mutation',
    'label.none': 'none',
    'label.rarity': 'Rarity',
    'label.all': 'All',
    'label.any': 'Any',
    'label.uncertain': 'Uncertain',
    'label.notRecognized': 'not recognized',
    'label.activeNow': 'active now',
    'label.inTarget': 'in target',
    'label.buildableFromYours': 'buildable from yours',
    // --------------------------------------------------------------- rarity
    'rarity.common': 'Common',
    'rarity.rare': 'Rare',
    'rarity.epic': 'Epic',
    'rarity.legendary': 'Legendary',
    'rarity.mythic': 'Mythic',
    'rarity.event': 'Event',
    // --------------------------------------------------------------- rarityFilter
    'rarityFilter.common': 'Common',
    'rarityFilter.rare': 'Rare',
    'rarityFilter.epic': 'Epic',
    'rarityFilter.legendary': 'Legendary',
    'rarityFilter.mythic': 'Mythic',
    'rarityFilter.event': 'Event',
    // --------------------------------------------------------------- color
    'color.none': 'Colorless',
    'color.blue': 'Blue',
    'color.red': 'Red',
    // --------------------------------------------------------------- plan
    'plan.result': 'Result',
    'plan.swapPlan': 'Swap plan',
    'plan.noSwapsNeeded': 'no swaps needed',
    'plan.whyMinimal': 'Why is this minimal?',
    'plan.swapsAloneNo': 'Swaps alone will not get you there',
    'plan.missingFromCurrent': 'Missing from current hive',
    'plan.extraInCurrent': 'Extra in current hive',
    'plan.activeCombos': 'Active combos',
    'plan.noCombosYet': 'No combos assembled yet. Check the catalog — 204 shapes with effects.',
    'plan.gain': 'Gain',
    'plan.keep': 'Keep',
    'plan.lose': 'Lose',
    'plan.combosUnchanged': 'The set of active combos will not change.',
    'plan.startWithHives': 'Start with your hives',
    'plan.quickStart': 'Quick start: press “Demo” above, or open the combo catalog and add a ready shape to the target.',
    'plan.open204Combos': 'Open 204 combos',
    'plan.combosFromMyBeesCount': 'Combos from my bees ({count})',
    'plan.copied': 'Plan copied to clipboard',
    'plan.exactBadge': 'Minimum · exact target',
    'plan.validPlanBadge': 'Valid plan · may not be minimal',
    'plan.budgetNote': 'Search budget reached: this plan is valid but may use more swaps than the true minimum.',
    'plan.loadDemo': 'Load demo hive',
    'plan.importScreenshot': 'Import screenshot',
    'plan.buildManually': 'Build manually',
    // --------------------------------------------------------------- import
    'import.stepUpload': 'Upload a hive screenshot',
    'import.stepCalibrate': 'Align the grid with the cells',
    'import.stepReview': 'Review the recognized bees',
    'import.autoDetect': 'Auto-detect',
    'import.center': 'Center of image',
    'import.snap': 'Snap to grid',
    'import.dropScreenshot': 'Drop the screenshot here',
    'import.screenshotAlt': 'Hive screenshot',
    'import.recognizing': 'Recognizing…',
    'import.recognizeBees': 'Recognize bees →',
    'import.openImageFailed': 'Could not open the image',
    'import.recognitionFailed': 'Recognition failed. Please try again.',
    'import.noUncertainLeft': 'No uncertain cells left — ready to apply',
    'import.colorMatch': 'bee color and box match',
    // --------------------------------------------------------------- natro
    'natro.titleImport': 'Bee list from Natro Macro',
    'natro.tabImport': 'Import from Natro',
    'natro.beeListPlaceholder': 'Paste the bee list from Natro Macro here',
    'natro.json': 'JSON',
    'natro.importWarning': 'Import replaces the hive contents (undo with ↶)',
    'natro.clipboardBlocked': 'The browser blocked clipboard access — click the box below and paste manually (Ctrl+V)',
    'natro.readFileFailed': 'Could not read the file',
    'natro.clipboardEmpty': 'Clipboard is empty',
    'natro.copiedToClipboard': 'Natro JSON copied to the clipboard',
    'natro.copyFailed': 'Could not copy the JSON',
    'natro.noBeesFound': 'No bees found in the list — nothing to import.',
    'natro.parseFailed': 'Could not parse the list.',
    // --------------------------------------------------------------- catalog
    'catalog.shapes204': '204 shapes',
    'catalog.buildableFromYourBees': 'buildable from your bees',
    'catalog.searchCombos': 'Search combos',
    'catalog.size': 'Size',
    'catalog.anySize': 'Any size',
    'catalog.gifted': 'Gifted',
    'catalog.giftedRequired': 'Gifted required',
    'catalog.noMutation': 'No mutation',
    'catalog.withMutation': 'With mutation',
    'catalog.showAll204': 'Show all 204',
    'catalog.nothingFound': 'Nothing found',
    // --------------------------------------------------------------- help
    'help.eyebrow': 'How it works',
    'help.title': 'Slot-Swapper, Hive Combo and HiveSwap',
    'help.whatSlotSwapper': 'What Slot-Swapper does',
    'help.whyMinimal': 'Why the plan is minimal',
    'help.comboRules': 'Hive Combo rules',
    'help.screenshotHowTo': 'Hive screenshot: how to take it right',
    'help.builder': 'Builder',
    'help.targetAndCombos': 'Target hive and combos',
    'help.slotNumbering': 'Slot numbering',
    'help.dataAndCredits': 'Data and credits',
    'help.touchKeyboard': 'Touch: tap a cell to select it, tap another cell to swap the two bees. Keyboard: Tab to the board, arrow keys move the focused cell, Enter or Space picks and places a bee. Desktop also supports drag and drop.',
    'help.unifiedUndo': 'One shared undo/redo history covers all edits, including hive size changes and loading the demo hive (Ctrl+Z / Ctrl+Shift+Z, ↶ / ↷).',
    'help.giftedDetection': 'Screenshot recognition reads the gold border as gifted (★) and the level number as a mutation hint. It cannot identify the mutation group; confirm gifted status and mutation group manually.',
    'help.exactAndMotion': '“Minimum · exact target” means the exact search finished within its budget and the swap count is minimal. “Valid plan · may not be minimal” means the budget was reached. With reduced motion enabled, autoplay stays off.',
  },

  ru: {
    // --------------------------------------------------------------- app
    'app.title': 'HiveSwap — минимум свапов для Hive Combos в Bee Swarm Simulator',
    'app.metaDescription': 'HiveSwap — планировщик свапов для Bee Swarm Simulator: минимальное число использований Слот-Сваппера для целевого хайва, 204 Hive Combos, импорт скриншотов и Natro Macro.',
    'app.home': 'HiveSwap — на главную',
    'app.sections': 'Разделы',
    'app.interfaceLanguage': 'Язык интерфейса',
    'app.offlineNote': 'работает офлайн · данные в браузере',
    'app.eyebrow': 'Планировщик · Слот-Сваппер',
    'app.hiveSizeAria': 'Число слотов в хайве',
    'app.sizeLabel': 'Слотов в хайве',
    'app.starterHive': 'Начальный хайв (5 рядов)',
    'app.maxHive': 'Максимальный хайв (10 рядов)',
    'app.demo': 'Пример',
    'app.resetAll': 'Сбросить всё',
    'app.currentEyebrow': 'Хайв 1 · что есть сейчас',
    'app.targetEyebrow': 'Хайв 2 · что хотите получить',
    'app.everythingCleared': 'Всё очищено',
    'app.currentHiveEmpty': 'Текущий хайв пуст — сначала заполните его',
    'app.hiveEmptyAddBees': 'Хайв пуст — сначала добавьте пчёл',
    'app.fillCurrentFirst': 'Сначала заполните текущий хайв — тогда покажем комбо из ваших пчёл',
    // --------------------------------------------------------------- tab
    'tab.planner': 'Свап-план',
    'tab.combos': 'Комбо',
    'tab.help': 'Справка',
    // --------------------------------------------------------------- hive
    'hive.current': 'Текущий хайв',
    'hive.target': 'Целевой хайв',
    'hive.grid': 'Сетка хайва',
    'hive.slotLabel': 'Слот {n}',
    'hive.giftedBee': 'Подарочная пчёла',
    'hive.allGifted': 'все подарочные',
    'hive.fromScreenshot': 'Из скриншота',
    'hive.fromScreenshotTitle': 'Загрузить скриншот хайва и распознать пчёл',
    'hive.giftAll': 'Одарить всех',
    'hive.copyCurrent': 'Взять из текущего',
    'hive.undo': 'Отменить',
    'hive.clear': 'Очистить хайв',
    'hive.noActiveCombos': 'Активных комбо нет',
    // --------------------------------------------------------------- tool
    'tool.paletteAndTools': 'Палитра и инструменты',
    'tool.hiveEditor': 'Редактор хайва',
    'tool.tool': 'Инструмент',
    'tool.brush': 'Кисть',
    'tool.select': 'Выбор',
    'tool.eraser': 'Ластик',
    'tool.eraserTitle': 'Ластик: кликните по ячейке, чтобы очистить её',
    'tool.currentBrush': 'Текущая кисть',
    'tool.brushGiftedTitle': 'Кисть ставит подарочных пчёл',
    'tool.mutationGroup': 'Группа мутации для кисти',
    'tool.searchBee': 'Поиск пчёлы',
    'tool.searchBeePlaceholder': 'Поиск пчёлы: Vector, Precise, мифик…',
    'tool.selectedCell': 'Выбранная ячейка',
    'tool.emptyPickBee': 'пусто — выберите пчёлу в палитре',
    // --------------------------------------------------------------- action
    'action.close': 'Закрыть',
    'action.cancel': 'Отмена',
    'action.clear': 'Очистить',
    'action.copy': 'Копировать',
    'action.reset': 'Сбросить',
    'action.resetFilters': 'Сбросить фильтры',
    'action.toTarget': 'В цель',
    'action.editTarget': 'Изменить цель',
    'action.openCatalog': 'Открыть каталог комбо',
    'action.pasteFromClipboard': 'Вставить из буфера',
    // --------------------------------------------------------------- label
    'label.empty': 'пусто',
    'label.gifted': 'Подарочная',
    'label.giftedRequired': 'нужны подарочные',
    'label.mutation': 'Мутация',
    'label.none': 'нет',
    'label.rarity': 'Редкость',
    'label.all': 'Все',
    'label.any': 'Неважно',
    'label.uncertain': 'Спорные',
    'label.notRecognized': 'не распознано',
    'label.activeNow': 'активно сейчас',
    'label.inTarget': 'в цели',
    'label.buildableFromYours': 'можно собрать из ваших',
    // --------------------------------------------------------------- rarity
    'rarity.common': 'Обычная',
    'rarity.rare': 'Редкая',
    'rarity.epic': 'Эпическая',
    'rarity.legendary': 'Легендарная',
    'rarity.mythic': 'Мифическая',
    'rarity.event': 'Ивентовая',
    // --------------------------------------------------------------- rarityFilter
    'rarityFilter.common': 'Обычные',
    'rarityFilter.rare': 'Редкие',
    'rarityFilter.epic': 'Эпические',
    'rarityFilter.legendary': 'Легендарные',
    'rarityFilter.mythic': 'Мифические',
    'rarityFilter.event': 'Ивентовые',
    // --------------------------------------------------------------- color
    'color.none': 'Бесцветная',
    'color.blue': 'Синяя',
    'color.red': 'Красная',
    // --------------------------------------------------------------- plan
    'plan.result': 'Результат',
    'plan.swapPlan': 'План свапов',
    'plan.noSwapsNeeded': 'свапов не нужно',
    'plan.whyMinimal': 'Почему это минимум?',
    'plan.swapsAloneNo': 'Только свапами не получится',
    'plan.missingFromCurrent': 'Не хватает в текущем хайве',
    'plan.extraInCurrent': 'Лишние в текущем хайве',
    'plan.activeCombos': 'Активные комбо',
    'plan.noCombosYet': 'Пока ни одно комбо не собрано. Загляните в каталог — там 204 фигуры с эффектами.',
    'plan.gain': 'Получите',
    'plan.keep': 'Сохраните',
    'plan.lose': 'Потеряете',
    'plan.combosUnchanged': 'Набор активных комбо не изменится.',
    'plan.startWithHives': 'Начните с хайвов',
    'plan.quickStart': 'Быстрый старт: нажмите «Пример» вверху или откройте каталог комбо и добавьте готовую фигуру в цель.',
    'plan.open204Combos': 'Открыть 204 комбо',
    'plan.combosFromMyBeesCount': 'Комбо из моих пчёл ({count})',
    'plan.copied': 'План скопирован в буфер обмена',
    'plan.exactBadge': 'Минимум · точно по цели',
    'plan.validPlanBadge': 'План подходит · не обязательно минимальный',
    'plan.budgetNote': 'Достигнут лимит перебора: план подходит, но свапов может быть больше минимального числа.',
    'plan.loadDemo': 'Загрузить пример хайва',
    'plan.importScreenshot': 'Импорт скриншота',
    'plan.buildManually': 'Собрать вручную',
    // --------------------------------------------------------------- import
    'import.stepUpload': 'Загрузите скриншот хайва',
    'import.stepCalibrate': 'Совместите сетку с ячейками',
    'import.stepReview': 'Проверьте распознанных пчёл',
    'import.autoDetect': 'Автоопределение',
    'import.center': 'По центру картинки',
    'import.snap': 'Привязка к сетке',
    'import.dropScreenshot': 'Перетащите скриншот сюда',
    'import.screenshotAlt': 'Скриншот хайва',
    'import.recognizing': 'Распознаём…',
    'import.recognizeBees': 'Распознать пчёлок →',
    'import.openImageFailed': 'Не удалось открыть изображение',
    'import.recognitionFailed': 'Ошибка распознавания. Попробуйте ещё раз.',
    'import.noUncertainLeft': 'Спорных ячеек больше нет — можно применять',
    'import.colorMatch': 'цвет пчёлы и бокс совпадают',
    // --------------------------------------------------------------- natro
    'natro.titleImport': 'Список пчёл из Natro Macro',
    'natro.tabImport': 'Импорт из Natro',
    'natro.beeListPlaceholder': 'Вставьте сюда список пчёл из Natro Macro',
    'natro.json': 'JSON',
    'natro.importWarning': 'Импорт заменит текущее содержимое хайва (отменяется кнопкой ↶)',
    'natro.clipboardBlocked': 'Браузер не дал доступ к буферу обмена — нажмите в поле ниже и вставьте вручную (Ctrl+V)',
    'natro.readFileFailed': 'Не удалось прочитать файл',
    'natro.clipboardEmpty': 'Буфер обмена пуст',
    'natro.copiedToClipboard': 'Natro JSON скопирован в буфер обмена',
    'natro.copyFailed': 'Не удалось скопировать JSON',
    'natro.noBeesFound': 'В списке нет пчёл — нечего импортировать.',
    'natro.parseFailed': 'Не удалось разобрать список.',
    // --------------------------------------------------------------- catalog
    'catalog.shapes204': '204 фигуры',
    'catalog.buildableFromYourBees': 'собираются из ваших пчёл',
    'catalog.searchCombos': 'Поиск по комбо',
    'catalog.size': 'Размер',
    'catalog.anySize': 'Любой размер',
    'catalog.gifted': 'Подарочная',
    'catalog.giftedRequired': 'Нужны подарочные',
    'catalog.noMutation': 'Без мутации',
    'catalog.withMutation': 'С мутацией',
    'catalog.showAll204': 'Показать все 204',
    'catalog.nothingFound': 'Ничего не найдено',
    // --------------------------------------------------------------- help
    'help.eyebrow': 'Как это работает',
    'help.title': 'Слот-Сваппер, Hive Combo и HiveSwap',
    'help.whatSlotSwapper': 'Что делает Слот-Сваппер',
    'help.whyMinimal': 'Почему план минимальный',
    'help.comboRules': 'Правила Hive Combo',
    'help.screenshotHowTo': 'Скриншот хайва: как снять правильно',
    'help.builder': 'Конструктор',
    'help.targetAndCombos': 'Целевой хайв и комбо',
    'help.slotNumbering': 'Нумерация слотов',
    'help.dataAndCredits': 'Данные и благодарности',
    'help.touchKeyboard': 'Тач: тап по ячейке выбирает её, тап по второй меняет двух пчёл местами. Клавиатура: Tab переводит фокус на доску, стрелки двигают выбор, Enter или Пробел берёт и ставит пчёлу. На компьютере работает перетаскивание.',
    'help.unifiedUndo': 'Единая история отмены и повтора охватывает все правки, включая смену размера хайва и загрузку примера (Ctrl+Z / Ctrl+Shift+Z, ↶ / ↷).',
    'help.giftedDetection': 'Распознавание скриншота читает золотую рамку как подарочность (★) и номер уровня — как признак мутации. Группу мутации оно не определяет: подтверждайте подарочность и группу мутации вручную.',
    'help.exactAndMotion': '«Минимум · точно по цели»: точный поиск завершился в пределах лимита, число свапов минимально. «План подходит · не обязательно минимальный»: достигнут лимит поиска. При уменьшенной анимации автопроигрывание отключено.',
  },
} as const;

export type Lang = 'en' | 'ru';
export type MessageKey = keyof typeof messages.en;

// Compile-time parity in both directions: no missing or extra keys in either locale.
const _enParity: Record<keyof typeof messages.ru, string> = messages.en;
const _ruParity: Record<MessageKey, string> = messages.ru;
void _enParity;
void _ruParity;

/** Extract the required {placeholder} names from a catalog message. */
type Vars<S extends string> = S extends `${string}{${infer K}}${infer R}`
  ? Record<K, string | number> & Vars<R>
  : Record<never, never>;

/** Required interpolation vars for a key; void when the message has no placeholders. */
export type MessageVars<K extends MessageKey> = keyof Vars<(typeof messages.en)[K]> extends never
  ? void
  : Vars<(typeof messages.en)[K]>;

const isDev =
  typeof process !== 'undefined'
    ? process.env.NODE_ENV !== 'production'
    : Boolean((import.meta as ImportMeta & { env?: { DEV?: boolean } }).env?.DEV);

/** Look up a catalog message with typed {placeholder} interpolation. */
export function t<K extends MessageKey>(
  lang: Lang,
  key: K,
  ...[vars]: keyof MessageVars<K> extends never ? [] : [MessageVars<K>]
): string {
  const raw: string = messages[lang][key];
  const provided = vars as Record<string, string | number> | undefined;
  if (!provided) {
    if (isDev && /\{\w+\}/.test(raw)) {
      throw new Error(`Missing vars for message "${key}"`);
    }
    return raw;
  }
  return raw.replace(/\{(\w+)\}/g, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(provided, name)) return String(provided[name]);
    if (isDev) throw new Error(`Missing var "${name}" for message "${key}"`);
    return match;
  });
}
