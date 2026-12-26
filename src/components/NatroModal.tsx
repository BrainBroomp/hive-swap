import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MAX_SIZE } from '../lib/hive';
import type { Cell } from '../lib/hive';
import { cellsToNatro, hiveSizeForTotal, parseNatroBeeList } from '../lib/natro';
import type { NatroEntry } from '../lib/natro';
import { BEE_ICON } from '../lib/beeAssets';
import type { HiveId, ToastKind } from '../lib/uiTypes';
import { beeName, useI18n } from '../lib/i18n';

const EXAMPLE =
  '{"type":"natro","basic":{"amount":2,"gifted":true},"bumble":{"amount":1,"gifted":false},"honey":{"amount":1,"gifted":false},"vector":{"amount":16,"gifted":false},"precise":{"amount":8,"gifted":false}}';

type NatroTab = 'import' | 'export';

interface NatroModalProps {
  hiveId: HiveId;
  hiveTitle: string;
  currentSize: number;
  cells: Cell[];
  onClose: () => void;
  onApply: (entries: NatroEntry[]) => void;
  onToast: (text: string, kind?: ToastKind) => void;
}

export function NatroModal({ hiveId, hiveTitle, currentSize, cells, onClose, onApply, onToast }: NatroModalProps) {
  const { t, lang } = useI18n();
  const [tab, setTab] = useState<NatroTab>('import');
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const parsed = useMemo(() => parseNatroBeeList(text), [text]);
  const tooMany = parsed.total > MAX_SIZE;
  const neededSize = parsed.total > 0 ? hiveSizeForTotal(parsed.total) : null;
  const nextSize = neededSize ? Math.max(currentSize, neededSize) : null;
  const canApply = parsed.ok && parsed.total > 0 && !tooMany && nextSize !== null;

  // Export: the hive as Natro Macro's "Export Hive Bee List (for Hive Builder)" JSON.
  const exported = useMemo(() => cellsToNatro(cells, currentSize), [cells, currentSize]);
  const exportEmpty = exported.total === 0;
  const exportFileName = `hiveswap-${hiveId}-hive-natro.json`;

  const apply = useCallback(() => {
    if (!canApply) return;
    onApply(parsed.entries);
  }, [canApply, onApply, parsed.entries]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && tab === 'import') {
        e.preventDefault();
        apply();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [apply, onClose, tab]);

  useEffect(() => {
    taRef.current?.focus();
  }, []);

  const readFile = async (file: File) => {
    try {
      const content = await file.text();
      setText(content);
      setFileName(file.name);
    } catch {
      onToast(t('Не удалось прочитать файл', 'Could not read the file'), 'warn');
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        onToast(t('Буфер обмена пуст', 'Clipboard is empty'), 'info');
        return;
      }
      setText(clip);
      setFileName('');
    } catch {
      onToast(
        t(
          'Браузер не дал доступ к буферу обмена — нажмите в поле ниже и вставьте вручную (Ctrl+V)',
          'The browser blocked clipboard access — click the box below and paste manually (Ctrl+V)',
        ),
        'warn',
      );
      taRef.current?.focus();
    }
  };

  const copyExport = async () => {
    if (exportEmpty) return;
    const okMsg = t('Natro JSON скопирован в буфер обмена', 'Natro JSON copied to the clipboard');
    try {
      await navigator.clipboard.writeText(exported.json);
      onToast(okMsg, 'ok');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = exported.json;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
      onToast(ok ? okMsg : t('Не удалось скопировать JSON', 'Could not copy the JSON'), ok ? 'ok' : 'warn');
    }
  };

  const downloadExport = () => {
    if (exportEmpty) return;
    const blob = new Blob([exported.json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    onToast(t(`Файл ${exportFileName} скачан`, `${exportFileName} downloaded`), 'ok');
  };

  const errorText = (() => {
    if (!text.trim()) return null;
    if (tooMany) {
      return t(
        `В списке ${parsed.total} пчёл — хайв вмещает максимум ${MAX_SIZE}. Уберите лишних из списка.`,
        `The list has ${parsed.total} bees — a hive holds at most ${MAX_SIZE}. Remove the extra ones.`,
      );
    }
    if (parsed.ok) return null;
    switch (parsed.error) {
      case 'invalid':
        return t(
          'Не удалось разобрать JSON. Скопируйте список из Natro Macro целиком (вместе с фигурными скобками).',
          'Could not parse the JSON. Copy the whole list from Natro Macro (including the curly braces).',
        );
      case 'unknown':
        return t(
          `Неизвестные пчёлы: ${(parsed.unknown ?? []).join(', ')}. Проверьте названия.`,
          `Unknown bees: ${(parsed.unknown ?? []).join(', ')}. Check the names.`,
        );
      case 'badAmount':
        return t(
          `Непонятное количество у: ${(parsed.unknown ?? []).join(', ')}.`,
          `Bad amount for: ${(parsed.unknown ?? []).join(', ')}.`,
        );
      case 'noneFound':
        return t('В списке нет пчёл — нечего импортировать.', 'No bees found in the list — nothing to import.');
      default:
        return t('Не удалось разобрать список.', 'Could not parse the list.');
    }
  })();

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal natro-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t(`Natro Macro: ${hiveTitle}`, `Natro Macro: ${hiveTitle}`)}
      >
        <header className="modal-head">
          <div>
            <div className="eyebrow">Natro Macro · {hiveTitle}</div>
            <h2>
              {tab === 'import'
                ? t('Список пчёл из Natro Macro', 'Bee list from Natro Macro')
                : t('Экспорт хайва в формате Natro', 'Export the hive in Natro format')}
            </h2>
          </div>
          <div className="modal-head-right">
            <span className="badge">{t(`${currentSize} слотов`, `${currentSize} slots`)}</span>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title={t('Закрыть', 'Close')}
              aria-label={t('Закрыть', 'Close')}
            >
              ✕
            </button>
          </div>
        </header>

        <div className="natro-tabs" role="tablist" aria-label={t('Natro Macro: импорт и экспорт', 'Natro Macro: import and export')}>
          <button
            type="button"
            role="tab"
            id="natro-tab-import"
            aria-selected={tab === 'import'}
            aria-controls="natro-panel-import"
            className={`natro-tab ${tab === 'import' ? 'is-active' : ''}`}
            onClick={() => setTab('import')}
          >
            <span className="natro-tab-arrow" aria-hidden="true">
              ⇩
            </span>{' '}
            {t('Импорт из Natro', 'Import from Natro')}
          </button>
          <button
            type="button"
            role="tab"
            id="natro-tab-export"
            aria-selected={tab === 'export'}
            aria-controls="natro-panel-export"
            className={`natro-tab ${tab === 'export' ? 'is-active' : ''}`}
            onClick={() => setTab('export')}
          >
            <span className="natro-tab-arrow" aria-hidden="true">
              ⇧
            </span>{' '}
            {t('Экспорт в Natro', 'Export to Natro')}
            <span className="natro-tab-count">{exported.total}</span>
          </button>
        </div>

        {tab === 'import' && (
          <>
            <div
              className="modal-body natro-body"
              role="tabpanel"
              id="natro-panel-import"
              aria-labelledby="natro-tab-import"
            >
              <div className="natro-help">
                {lang === 'ru' ? (
                  <>
                    В Natro Macro откройте <b>Hive Tools → Export Hive Bee List (for Hive Builder)</b>, скопируйте JSON и
                    вставьте его сюда. Понимает и простой текст: <code>16 Vector</code>, <code>Precise x8 gifted</code>,{' '}
                    <code>Basic: 2</code>.
                  </>
                ) : (
                  <>
                    In Natro Macro open <b>Hive Tools → Export Hive Bee List (for Hive Builder)</b>, copy the JSON and
                    paste it here. Plain text works too: <code>16 Vector</code>, <code>Precise x8 gifted</code>,{' '}
                    <code>Basic: 2</code>.
                  </>
                )}
              </div>

              <div className="natro-row">
                <button type="button" className="btn btn-ghost btn-sm" onClick={pasteFromClipboard}>
                  📋 {t('Вставить из буфера', 'Paste from clipboard')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()}>
                  📄 {t('Из файла…', 'From file…')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setText(EXAMPLE);
                    setFileName('');
                  }}
                >
                  {t('Пример', 'Example')}
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,.txt,application/json,text/plain"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void readFile(f);
                    e.target.value = '';
                  }}
                />
                {fileName && <span className="file-chip">{fileName}</span>}
              </div>

              <label className="natro-field">
                <span className="visually-hidden">{t('Список пчёл', 'Bee list')}</span>
                <textarea
                  ref={taRef}
                  className="natro-textarea"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    setFileName('');
                  }}
                  placeholder={EXAMPLE}
                  spellCheck={false}
                  rows={7}
                  aria-label={t('Вставьте сюда список пчёл из Natro Macro', 'Paste the bee list from Natro Macro here')}
                />
              </label>

              {!text.trim() && (
                <div className="natro-msg natro-msg-info">
                  {t(
                    'Вставьте экспорт из Natro Macro или текст вида «16 Vector» — HiveSwap покажет, что распознал, до импорта.',
                    'Paste the Natro Macro export or text like “16 Vector” — HiveSwap previews what it parsed before importing.',
                  )}
                </div>
              )}

              {errorText && (
                <div className="natro-msg natro-msg-bad" role="alert">
                  ⚠ {errorText}
                </div>
              )}

              {parsed.ok && !tooMany && nextSize !== null && (
                <div className="natro-preview">
                  <div className="natro-summary">
                    <span className="rev-pill rev-ok">
                      ✓ {t(`Распознано: ${parsed.total} пчёл`, `Recognized: ${parsed.total} bees`)}
                    </span>
                    {parsed.giftedTotal > 0 && (
                      <span className="rev-pill rev-gifted">
                        ★ {t(`подарочных: ${parsed.giftedTotal}`, `gifted: ${parsed.giftedTotal}`)}
                      </span>
                    )}
                    <span className="rev-pill rev-neutral">
                      {t(`хайв: ${nextSize} слотов`, `hive: ${nextSize} slots`)}
                    </span>
                    {parsed.format && (
                      <span className="rev-pill rev-neutral">
                        {parsed.format === 'natro-json'
                          ? 'Natro Macro JSON'
                          : parsed.format === 'json'
                            ? t('JSON', 'JSON')
                            : t('текст', 'text')}
                      </span>
                    )}
                  </div>
                  <div className="natro-chips">
                    {parsed.entries.map((e) => (
                      <span key={`${e.bee}|${e.gifted ? 1 : 0}`} className={`natro-chip ${e.gifted ? 'is-gifted' : ''}`}>
                        <img src={BEE_ICON[e.bee]} alt="" />
                        <span>
                          {e.count}× {beeName(e.bee, lang)}
                          {e.gifted ? ' ★' : ''}
                        </span>
                      </span>
                    ))}
                  </div>
                  <div className="natro-notes muted small">
                    {nextSize > currentSize && (
                      <p>
                        {t(
                          `Хайв будет увеличен с ${currentSize} до ${nextSize} слотов — список не помещается в текущий размер.`,
                          `The hive will grow from ${currentSize} to ${nextSize} slots — the list does not fit the current size.`,
                        )}
                      </p>
                    )}
                    {nextSize > parsed.total && (
                      <p>
                        {t(
                          `Слоты ${parsed.total + 1}–${nextSize} останутся пустыми — их можно заполнить в конструкторе.`,
                          `Slots ${parsed.total + 1}–${nextSize} will stay empty — fill them in the builder.`,
                        )}
                      </p>
                    )}
                    <p>
                      {t(
                        'Natro Macro экспортирует только количество и подарочность, без позиций слотов. HiveSwap расставит пчёл по порядку списка, начиная со слота 1 (нижний левый); нужный порядок можно навести перетаскиванием или комбо.',
                        'Natro Macro exports only counts and gifted flags, no slot positions. HiveSwap places the bees in list order starting from slot 1 (bottom-left); rearrange them by dragging or with combos.',
                      )}
                    </p>
                  </div>
                </div>
              )}
            </div>

            <footer className="natro-foot">
              <span className="muted small">
                {t('Импорт заменит текущее содержимое хайва (отменяется кнопкой ↶)', 'Import replaces the hive contents (undo with ↶)')}
              </span>
              <div className="row gap-8 wrap">
                <button type="button" className="btn btn-ghost" onClick={onClose}>
                  {t('Отмена', 'Cancel')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  id="natro-import-apply-btn"
                  onClick={apply}
                  disabled={!canApply}
                  title={canApply ? t('Импортировать (Ctrl+Enter)', 'Import (Ctrl+Enter)') : undefined}
                >
                  {t(`Импортировать в хайв (${parsed.total})`, `Import into hive (${parsed.total})`)}
                </button>
              </div>
            </footer>
          </>
        )}

        {tab === 'export' && (
          <>
            <div
              className="modal-body natro-body"
              role="tabpanel"
              id="natro-panel-export"
              aria-labelledby="natro-tab-export"
            >
              <div className="natro-help natro-help-export">
                {lang === 'ru' ? (
                  <>
                    Это тот же JSON, который копирует кнопка <b>Hive Tools → Export Hive Bee List (for Hive Builder)</b> в
                    Natro Macro. Вставьте его в команду <code>/hive import</code> Hive Builder или сохраните файлом.
                  </>
                ) : (
                  <>
                    This is the same JSON Natro Macro copies with <b>Hive Tools → Export Hive Bee List (for Hive Builder)</b>.
                    Paste it into Hive Builder&apos;s <code>/hive import</code> command or save it as a file.
                  </>
                )}
              </div>

              {exportEmpty ? (
                <div className="natro-msg natro-msg-info" id="natro-export-empty">
                  {t(
                    'Хайв пуст — добавьте пчёл, и здесь появится JSON для экспорта в Natro Macro.',
                    'This hive is empty — add some bees and the JSON for Natro Macro will appear here.',
                  )}
                </div>
              ) : (
                <div className="natro-export" id="natro-export-ready">
                  <div className="natro-summary">
                    <span className="rev-pill rev-ok">
                      ✓ {t(`пчёл: ${exported.total}`, `bees: ${exported.total}`)}
                    </span>
                    <span className="rev-pill rev-gifted">
                      ★ {t(`подарочных: ${exported.gifted}`, `gifted: ${exported.gifted}`)}
                    </span>
                    <span className="rev-pill rev-neutral">
                      {t(`видов: ${exported.kinds}`, `species: ${exported.kinds}`)}
                    </span>
                    <span className="rev-pill rev-neutral">
                      {t(`хайв: ${currentSize} слотов`, `hive: ${currentSize} slots`)}
                    </span>
                  </div>

                  <div className="natro-chips">
                    {exported.entries.map((e) => (
                      <span key={e.bee} className={`natro-chip ${e.gifted ? 'is-gifted' : ''}`}>
                        <img src={BEE_ICON[e.bee]} alt="" />
                        <span>
                          {e.count}× {beeName(e.bee, lang)}
                          {e.gifted ? ' ★' : ''}
                        </span>
                      </span>
                    ))}
                  </div>

                  <label className="natro-field">
                    <span className="visually-hidden">{t('JSON для Natro Macro', 'JSON for Natro Macro')}</span>
                    <textarea
                      className="natro-textarea natro-export-text"
                      value={exported.json}
                      readOnly
                      rows={6}
                      spellCheck={false}
                      onFocus={(e) => e.currentTarget.select()}
                      onClick={(e) => e.currentTarget.select()}
                      aria-label={t('JSON хайва в формате Natro Macro', 'Hive JSON in Natro Macro format')}
                    />
                  </label>
                </div>
              )}

              <div className="natro-notes muted small">
                <p>
                  {t(
                    'Natro Macro хранит только количество пчёл и флаг «подарочная»: позиции слотов и мутации в JSON не попадают.',
                    'Natro Macro stores only bee counts and a gifted flag: slot positions and mutations are not part of the JSON.',
                  )}
                </p>
                {exported.mixed.length > 0 && (
                  <p className="natro-mixed-note">
                    ⚠{' '}
                    {t(
                      `У вида ${exported.mixed
                        .map((m) => `${beeName(m.bee, lang)} (${m.gifted} из ${m.total} ★)`)
                        .join(', ')} есть и обычные, и подарочные пчёлы — Natro хранит один флаг на вид, поэтому такие виды записаны как обычные (gifted:false).`,
                      `${exported.mixed
                        .map((m) => `${beeName(m.bee, lang)} (${m.gifted} of ${m.total} ★)`)
                        .join(', ')} mix normal and gifted bees — Natro keeps one gifted flag per species, so these species are written as normal (gifted:false).`,
                    )}
                  </p>
                )}
                {!exportEmpty && exported.total < currentSize && (
                  <p>
                    {t(
                      `Пустые слоты (${currentSize - exported.total}) в экспорт не входят.`,
                      `Empty slots (${currentSize - exported.total}) are not exported.`,
                    )}
                  </p>
                )}
              </div>
            </div>

            <footer className="natro-foot">
              <span className="muted small">
                {t('Файл: ', 'File: ')}
                <code className="natro-filename">{exportFileName}</code>
              </span>
              <div className="row gap-8 wrap">
                <button type="button" className="btn btn-ghost" id="natro-export-close-btn" onClick={onClose}>
                  {t('Закрыть', 'Close')}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  id="natro-download-btn"
                  onClick={downloadExport}
                  disabled={exportEmpty}
                >
                  ⬇ {t('Скачать .json', 'Download .json')}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  id="natro-copy-btn"
                  onClick={copyExport}
                  disabled={exportEmpty}
                >
                  📋 {t('Скопировать JSON', 'Copy JSON')}
                </button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
