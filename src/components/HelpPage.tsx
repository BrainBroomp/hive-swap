import { useI18n } from '../lib/i18n';

interface HelpPageProps {
  onGoPlanner: () => void;
  onGoCatalog: () => void;
}

export function HelpPage({ onGoPlanner, onGoCatalog }: HelpPageProps) {
  const { t, lang } = useI18n();
  return (
    <div className="help">
      <div className="help-head">
        <div>
          <div className="eyebrow">{t('Как это работает', 'How it works')}</div>
          <h2>{t('Слот-Сваппер, Hive Combo и HiveSwap', 'Slot-Swapper, Hive Combo and HiveSwap')}</h2>
          <p className="catalog-lead">
            {t(
              'Коротко: приложение берёт ваш текущий хайв и желаемый хайв, проверяет, что набор пчёл совпадает, и ищет минимальное число обменов двух слотов. Дополнительно оно показывает, какие Hive Combo активны сейчас и какие появятся после свапов.',
              'In short: the app takes your current hive and the hive you want, checks that both contain the same set of bees, and finds the minimum number of two-slot swaps. It also shows which Hive Combos are active now and which will appear after the swaps.',
            )}
          </p>
        </div>
        <div className="row gap-8 wrap">
          <button type="button" className="btn btn-primary" onClick={onGoPlanner}>
            {t('К планировщику', 'Open planner')}
          </button>
          <button type="button" className="btn btn-ghost" onClick={onGoCatalog}>
            {t('Каталог комбо', 'Combo catalog')}
          </button>
        </div>
      </div>

      <div className="help-grid">
        <section className="help-card">
          <div className="help-icon">⇄</div>
          <h3>{t('Что делает Slot-Swapper', 'What Slot-Swapper does')}</h3>
          {lang === 'ru' ? (
            <>
              <p>
                Слот-Сваппер появился в обновлении <b>25 декабря 2026</b> вместе с Hive Combo. Он меняет местами двух
                пчёл в хайве. Пчёлы сохраняют уровень, статы, подарочность, мутации и биквипы — поэтому свапами нельзя
                превратить одну пчёлку в другую.
              </p>
              <p>
                Если в целевом хайве другой набор пчёл (или не хватает подарочной/мутации), HiveSwap честно скажет, кого
                не хватает и кто лишний, и не будет строить невозможный план.
              </p>
            </>
          ) : (
            <>
              <p>
                Slot-Swapper arrived in the <b>December 25, 2026</b> update together with Hive Combo. It swaps two bees in
                the hive. Bees keep their level, stats, gifted status, mutations and beequips — so swaps can never turn
                one bee into another.
              </p>
              <p>
                If the target hive has a different bee set (or a gifted bee / mutation is missing), HiveSwap tells you
                exactly what is missing and what is extra instead of building an impossible plan.
              </p>
            </>
          )}
        </section>

        <section className="help-card">
          <div className="help-icon">Σ</div>
          <h3>{t('Почему план минимальный', 'Why the plan is minimal')}</h3>
          {lang === 'ru' ? (
            <>
              <p>
                Представьте каждую перемешанную ячейку как стрелку «сейчас пчела A → должна быть B». Так как набор пчёл
                одинаковый, стрелки замыкаются в циклы. Цикл из <b>L</b> ячеек чинится за <b>L − 1</b> обменов.
              </p>
              <p>
                HiveSwap ищет разбиение на <b>максимальное число циклов</b> (это и есть минимум свапов), корректно
                используя одинаковых пчёл-дублей: например, два Vector в разных местах не нужно различать. Один свап
                увеличивает число циклов максимум на 1, поэтому меньше, чем <b>E − C</b>, не получится.
              </p>
            </>
          ) : (
            <>
              <p>
                Picture every mismatched cell as an arrow “currently bee A → should be B”. Since both hives hold the same
                bees, the arrows close into cycles. A cycle of <b>L</b> cells is fixed in <b>L − 1</b> swaps.
              </p>
              <p>
                HiveSwap finds a decomposition with the <b>maximum number of cycles</b> (that is the minimum number of
                swaps), handling identical duplicate bees correctly: two Vectors in different places do not need to be
                told apart. One swap increases the cycle count by at most 1, so fewer than <b>E − C</b> swaps is impossible.
              </p>
            </>
          )}
        </section>

        <section className="help-card">
          <div className="help-icon">⬡</div>
          <h3>{t('Правила Hive Combo', 'Hive Combo rules')}</h3>
          <ul>
            <li>{t('204 комбо; фигура занимает от 3 до 6 пчёл.', '204 combos; a shape uses 3 to 6 bees.')}</li>
            <li>
              {t(
                'Форму можно только сдвигать по хайву — поворачивать и отражать нельзя.',
                'A shape can only be moved around the hive — it cannot be rotated or mirrored.',
              )}
            </li>
            <li>
              {t(
                'У некоторых комбо есть требования: подарочные пчёлы (★) и/или группа мутации у всех пчёл фигуры.',
                'Some combos require gifted bees (★) and/or the same mutation group on every bee of the shape.',
              )}
            </li>
            <li>{t('Одна пчела может входить только в одно активное комбо.', 'A bee can be part of only one active combo.')}</li>
            <li>
              {t(
                'Если фигуры пересекаются, активными считаются комбо по правилу BSS Tools: сначала более крупные, затем по порядку кодов; показ цветных рамок совпадает с BSS Tools.',
                'When shapes overlap, active combos follow the BSS Tools rule: larger combos first, then by code order; the colored frames match BSS Tools.',
              )}
            </li>
          </ul>
        </section>

        <section className="help-card help-card-wide">
          <div className="help-icon">📷</div>
          <h3>{t('Скриншот хайва: как снять правильно', 'Hive screenshot: how to take it right')}</h3>
          <div className="shot-guide shot-guide-inline">
            <ol className="shot-guide-steps">
              <li>
                <span className="shot-step-no">1</span>
                <span>
                  <b>{t('Снимите все биквипы с пчёл', 'Take off all beequips from your bees')}</b>
                  <span className="shot-step-sub">
                    {t(
                      'Биквипы (шляпы, цветы, инструменты) закрывают морды пчёл, и распознавание ошибается.',
                      'Bequips (hats, flowers, instruments) cover bee faces and make recognition guess wrong.',
                    )}
                  </span>
                </span>
              </li>
              <li>
                <span className="shot-step-no">2</span>
                <span>
                  <b>{t('Войдите в просмотр хайва (Hive View) и сделайте скриншот всего экрана', 'Enter Hive View and take a screenshot of the whole screen')}</b>
                  <span className="shot-step-sub">
                    {t(
                      'Не одного окна и не части экрана — нужен весь экран целиком, как в игре.',
                      'Not a single window or a part of the screen — the full screen, straight from the game.',
                    )}
                  </span>
                </span>
              </li>
              <li>
                <span className="shot-step-no">3</span>
                <span>
                  <b>{t('Не обрезайте хайв и заранее выберите число слотов', 'Do not crop the hive and pick the slot count first')}</b>
                  <span className="shot-step-sub">
                    {t(
                      'Число слотов (25–50) выбирается вверху планировщика — сетка построится по нижним рядам.',
                      'Pick the slot count (25–50) at the top of the planner — the grid is built from the bottom rows.',
                    )}
                  </span>
                </span>
              </li>
            </ol>
          </div>
          <ul>
            <li>
              {t(
                'На шаге разметки сетку можно двигать мышкой и менять размер ползунками.',
                'At the calibration step you can drag the grid and resize it with the sliders.',
              )}
            </li>
            <li>
              {t(
                'Распознавание — помощник, а не истина: уровни, биквипы и рамки комбо частично закрывают лица. Жёлтые и красные ячейки проверьте вручную (клик по ячейке → подсказки → выбрать пчёлку).',
                'Recognition is an assistant, not the truth: levels, beequips and combo frames partly cover faces. Check yellow and red cells by hand (click a cell → suggestions → pick a bee).',
              )}
            </li>
            <li>
              {t(
                'При проверке всё ищется: список слотов фильтруется по номеру или названию пчёлки (Vector, Вектор, «мифик», «подарочная»), кнопки ‹ › или Alt+←/→ листают слоты, фильтр «Спорные» оставляет только несогласованные. В палитре есть свой поиск по названию и редкости: клавиша / переводит курсор в него, Enter ставит первую найденную пчёлку в выбранный слот.',
                'Review is searchable: the slot list filters by slot number or bee name (Vector, Вектор, “mythic”, “gifted”), ‹ › or Alt+←/→ step through slots, and the Uncertain filter keeps only unresolved cells. The bee picker has its own search by name and rarity: press / to jump to it and Enter to place the first match into the selected slot.',
              )}
            </li>
            <li>
              {t(
                'При проверке HiveSwap сравнивает цвет самой пчелы и цвет её соты (бокса) и показывает, совпадает ли цвет у выбранной пчёлки со скриншотом.',
                'During review HiveSwap compares the bee color and its cell (box) color and shows whether the selected bee matches the screenshot by color.',
              )}
            </li>
            <li>
              {t(
                'Подарочность и мутации по скриншоту не определяются — отметьте их вручную в режиме «Выбор» или при проверке распознавания, если они важны для цели.',
                'Gifted status and mutations are not detected from screenshots — mark them by hand in Select mode or during review if they matter for the target.',
              )}
            </li>
          </ul>
        </section>

        <section className="help-card">
          <div className="help-icon">✎</div>
          <h3>{t('Конструктор', 'Builder')}</h3>
          <ul>
            <li>
              {lang === 'ru' ? (
                <>
                  <b>Кисть</b> — клик по ячейке ставит выбранную в палитре пчёлку. Переключатель «★ Подарочная» и
                  «Мутация» задают параметры для кисти.
                </>
              ) : (
                <>
                  <b>Brush</b> — click a cell to place the bee selected in the palette. The “★ Gifted” toggle and
                  “Mutation” select set the brush parameters.
                </>
              )}
            </li>
            <li>
              {lang === 'ru' ? (
                <>
                  <b>Выбор</b> — клик по ячейке открывает редактор слота: подарочность, группа мутации, очистка.
                </>
              ) : (
                <>
                  <b>Select</b> — click a cell to open the slot editor: gifted status, mutation group, clear.
                </>
              )}
            </li>
            <li>
              {lang === 'ru' ? (
                <>
                  <b>Ластик</b> или правая кнопка мыши — очистить ячейку.
                </>
              ) : (
                <>
                  <b>Eraser</b> or right mouse button clears a cell.
                </>
              )}
            </li>
            <li>
              {lang === 'ru' ? (
                <>
                  <b>Перетаскивание</b> — пчёлку из ячейки можно перетащить на другую ячейку того же хайва (обмен
                  местами), а из палитры — сразу на ячейку. Перетаскивание из текущего хайва в целевой копирует пчёлку.
                </>
              ) : (
                <>
                  <b>Drag and drop</b> — drag a bee from a cell onto another cell of the same hive to swap them, or drag
                  from the palette straight onto a cell. Dragging from the current hive into the target copies the bee.
                </>
              )}
            </li>
            <li>
              {t(
                'Кнопка «↶» отменяет последнее действие в каждом хайве отдельно. «★ Одарить всех» отмечает все заполненные слоты подарочными (повторное нажатие снимает отметку).',
                'The “↶” button undoes the last action in each hive separately. “★ Gift all” marks every filled slot as gifted (press again to remove the mark).',
              )}
            </li>
            <li>
              {t(
                'Кнопка «⇅ Natro» открывает окно Natro Macro. Вкладка «Импорт» принимает список пчёл (JSON Natro, простой JSON или строки вида «16 Vector»). Вкладка «Экспорт» отдаёт хайв в формате Natro Macro (Hive Tools → Export Hive Bee List): JSON можно скопировать или скачать файлом. Natro хранит только количество и подарочность — позиции слотов и мутации в JSON не попадают, а виды из обычных и подарочных пчёл записываются как обычные (окно предупредит об этом).',
                'The “⇅ Natro” button opens the Natro Macro dialog. The Import tab accepts a bee list (Natro JSON, plain JSON or lines like “16 Vector”). The Export tab turns the hive into Natro Macro’s “Export Hive Bee List” JSON — copy it or download it as a file. Natro stores only counts and a gifted flag: slot positions and mutations are not part of the JSON, and species mixing normal and gifted bees are written as normal (the dialog warns about it).',
              )}
            </li>
          </ul>
        </section>

        <section className="help-card">
          <div className="help-icon">🎯</div>
          <h3>{t('Целевой хайв и комбо', 'Target hive and combos')}</h3>
          {lang === 'ru' ? (
            <>
              <p>
                Цель можно собрать вручную, загрузить скриншотом, импортировать из Natro Macro, скопировать из текущего
                («↑ Взять из текущего») или добавить готовые фигуры из каталога кнопкой «+ В цель». HiveSwap сам выбирает
                место для фигуры: сначала туда, где уже стоят нужные пчёлы, и перекрывает как можно меньше чужих.
              </p>
              <p>
                В каталоге есть фильтр <b>«Собираются из моих пчёл»</b> — он учитывает и подарочность, и мутации, и
                размер хайва. Кнопка <b>«🧩 Комбо из моих пчёл»</b> на карточке текущего хайва (и в панели плана) сразу
                открывает каталог только с теми комбо, которые можно собрать из уже имеющихся пчёл — ничего не добавляя
                и не убирая; рядом с кнопкой видно их число. Если цель отличается от текущего хайва набором пчёл, панель
                плана покажет, каких пчёл нужно заменить в игре.
              </p>
              <p>
                Наведите курсор на шаг плана — нужные два слота подсветятся на обоих хайвах буквами <b>A</b> и <b>B</b> и
                стрелкой, показывающей обмен.
              </p>
            </>
          ) : (
            <>
              <p>
                Build the target by hand, upload a screenshot, import from Natro Macro, copy the current hive (“↑ Take from
                current”), or stamp ready shapes from the catalog with “+ To target”. HiveSwap picks the placement itself:
                first where the right bees already sit, overwriting as few others as possible.
              </p>
              <p>
                The catalog has a <b>“Buildable from my bees”</b> filter that takes gifted status, mutations and hive size
                into account. The <b>“🧩 Combos from my bees”</b> button on the current hive card (and in the plan panel)
                opens the catalog pre-filtered to combos you can build from your existing bees only — nothing added or
                removed — and shows how many there are. If the target differs from the current hive by bee set, the plan
                panel lists which bees to replace in game.
              </p>
              <p>
                Hover a step in the plan — its two slots light up on both hives with letters <b>A</b> and <b>B</b> and an
                arrow showing the exchange.
              </p>
            </>
          )}
        </section>
      </div>

      <div className="help-foot">
        <h3>{t('Нумерация слотов', 'Slot numbering')}</h3>
        <p>
          {t(
            'В HiveSwap слоты нумеруются снизу вверх, слева направо: слот 1 — нижний левый, слот 5 — нижний правый, слот 50 — верхний правый (при 50 слотах). В игре номера не видны, поэтому ориентируйтесь на подсветку хайва и координаты «столбец / ряд» в подсказках к шагам.',
            'HiveSwap numbers slots bottom-up, left to right: slot 1 is bottom-left, slot 5 is bottom-right, slot 50 is top-right (with 50 slots). The game does not show these numbers, so rely on the highlighted hives and the “column / row” coordinates in the step tooltips.',
          )}
        </p>
        <h3>{t('Данные и благодарности', 'Data and credits')}</h3>
        <p className="muted">
          {t(
            'Данные комбо и иконки пчёл взяты с сайта BSS Tools (обновление Hive Combos от 25 декабря 2026). Формат импорта и экспорта списка пчёл — из Natro Macro (Hive Tools). Интерфейс переключается между русским и английским (RU / EN), язык по умолчанию берётся из настроек браузера. HiveSwap — неофициальный фанатский инструмент и не связан с Onett, Roblox, BSS Tools или Natro Macro. Всё считается прямо в браузере: хайвы сохраняются только в вашем localStorage, скриншоты никуда не загружаются.',
            'Combo data and bee icons come from BSS Tools (December 25, 2026 Hive Combos update). The bee list import and export format follows Natro Macro (Hive Tools). The interface switches between Russian and English (RU / EN); the default language comes from your browser settings. HiveSwap is an unofficial fan tool and is not affiliated with Onett, Roblox, BSS Tools or Natro Macro. Everything runs in your browser: hives are stored only in your localStorage and screenshots are never uploaded.',
          )}
        </p>
      </div>
    </div>
  );
}
