// 学習の画面 (カレンダーのパネルの「学習」タブ)。一覧・追加と編集のフォーム・項目の画面の 3 つを切り替える。
// 計算は study.js・study-import.js、日付の部品は calendar.js にある。ここは画面 (DOM) を組み立てるだけ。
// ユーザーが入力した文字 (名前など) は、必ず textContent / value で入れる (innerHTML には入れない)。
// 押せる要素は button・label・input を使い、キーボードでも操作できるようにする。

import { monthDays, parseDateKey, toDateKey } from './calendar.js';
import {
  MAX_ITEMS, MAX_CHAPTERS, MAX_PROBLEM, MAX_TITLE_LENGTH,
  nextStudyId, totalProblems, chapterProgress, dailyQuota, remainingProblems, dayPlan, toggleRestDay,
  addProgress, removeProgress, makeItem, updateItem, suggestRange,
} from './study.js';
import { parseStudyImport, studyPrompt } from './study-import.js';

// 取り込みの失敗の reason → 文言の項目 (行番号を差し込むものは line を渡す)
const IMPORT_ERRORS = {
  'no-header': 'studyImportNoHeader',
  'no-end': 'studyImportNoEnd',
  'bad-line': 'studyImportBadLine',
  'bad-range': 'studyImportBadRange',
  overlap: 'studyImportOverlap',
  'too-many': 'studyImportTooMany',
  empty: 'studyImportEmpty',
};
// 保存の失敗の reason → 文言の項目
const SAVE_ERRORS = {
  title: 'studyErrorTitle',
  period: 'studyErrorPeriod',
  'no-chapters': 'studyErrorNoChapters',
  chapter: 'studyErrorChapter',
  overlap: 'studyErrorOverlap',
  'too-many': 'studyErrorTooMany',
};

const DEFAULT_PERIOD_DAYS = 30;

// 要素を作る小さな道具。text は textContent で入れる
function h(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(className, text, onClick) {
  const el = h('button', className, text);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

// ラベルつきの入力欄 (.field)。input はラベルの中に入れて、読み上げとタップで結びつける
function field(labelText, input) {
  const label = h('label', 'field');
  label.append(h('span', '', labelText), input);
  return label;
}

function textInput(value, onInput, extra = {}) {
  const input = h('input', 'text-input');
  input.type = extra.type ?? 'text';
  input.value = value;
  if (extra.maxLength) input.maxLength = extra.maxLength;
  if (extra.min !== undefined) input.min = String(extra.min);
  if (extra.max !== undefined) input.max = String(extra.max);
  if (extra.inputMode) input.inputMode = extra.inputMode;
  input.addEventListener('input', () => onInput(input.value));
  return input;
}

const numberInput = (value, onInput) => textInput(value, onInput, { type: 'number', min: 1, max: MAX_PROBLEM, inputMode: 'numeric' });

const toNumber = (text) => (String(text).trim() === '' ? NaN : Number(text));

// deps.language は、言語を変えたあとの描き直しで読み直せるように、描くときに取り出す (renderer.js 側は getter で渡す)
export function createStudyPanel(deps) {
  const { root, getStudy, setStudy, today, t, formatDate, copyText } = deps;
  const count = (n) => new Intl.NumberFormat(deps.language).format(n);
  const dateText = (key, options = { year: 'numeric', month: 'short', day: 'numeric' }) => formatDate(parseDateKey(key), options);

  // 見ている画面と、入力の途中の値 (描き直しても消えないように、ここに持つ)
  let view = { name: 'list' }; // 'list' | 'item' | 'form'
  let form = null; // フォームの下書き
  let itemView = null; // 項目の画面の状態 (月・選んだ日・記入欄)
  let pendingFocus = null; // 描き直したあとにフォーカスを戻す先 (CSS セレクター)。'heading' なら見出し

  const items = () => getStudy().items;
  const findItem = (id) => items().find((item) => item.id === id) ?? null;

  function replaceItem(next) {
    setStudy({ items: items().map((item) => (item.id === next.id ? next : item)) });
  }

  function go(next, focus = 'heading') {
    view = next;
    pendingFocus = focus;
    render();
  }

  // --- 部品 ---

  function bar(solved, total, label) {
    const percent = total === 0 ? 0 : Math.round((solved / total) * 100);
    const wrap = h('div', 'study-bar');
    wrap.setAttribute('role', 'progressbar');
    wrap.setAttribute('aria-label', label);
    wrap.setAttribute('aria-valuemin', '0');
    wrap.setAttribute('aria-valuemax', String(total));
    wrap.setAttribute('aria-valuenow', String(solved));
    const fill = h('div', 'study-bar-fill');
    fill.style.width = `${percent}%`;
    wrap.append(fill);
    return wrap;
  }

  const solvedTotal = (item) => chapterProgress(item).reduce((sum, c) => sum + c.solved, 0);

  // 今日の目標の文 (期間の外・休日・終わったときは別の文言)
  function quotaText(item, todayKey) {
    if (todayKey < item.start) return t('studyQuotaBefore', { date: dateText(item.start) });
    if (todayKey > item.end) return t('studyQuotaAfter');
    if (totalProblems(item) > 0 && remainingProblems(item) === 0) return t('studyQuotaDone');
    if (item.restDays.includes(todayKey)) return t('studyQuotaRest');
    return t('studyQuota', { count: count(dailyQuota(item, todayKey)) });
  }

  const periodText = (item) => t('studyPeriod', { start: dateText(item.start), end: dateText(item.end) });

  function heading(text) {
    const el = h('h3', 'study-heading', text);
    el.tabIndex = -1;
    el.dataset.studyHeading = '';
    return el;
  }

  // --- 一覧 ---

  function renderList(todayKey) {
    const list = h('div', 'study-list');
    if (items().length === 0) {
      list.append(h('p', 'hint study-empty', t('studyEmpty')));
    }
    for (const item of items()) {
      const total = totalProblems(item);
      const solved = solvedTotal(item);
      const card = h('button', 'study-card');
      card.type = 'button';
      card.dataset.itemId = item.id;
      card.append(
        h('span', 'study-card-title', item.title),
        h('span', 'hint', periodText(item)),
        bar(solved, total, t('studyProgressCount', { solved: count(solved), total: count(total) })),
        h('span', 'study-card-count', t('studyProgressCount', { solved: count(solved), total: count(total) })),
        h('span', 'study-card-quota', quotaText(item, todayKey)),
      );
      card.addEventListener('click', () => openItem(item.id));
      list.append(card);
    }
    const add = button('secondary', t('studyAdd'), () => openForm(null));
    add.disabled = items().length >= MAX_ITEMS;
    list.append(add);
    return list;
  }

  // --- 追加・編集のフォーム ---

  function openForm(item) {
    const todayKey = today();
    if (item) {
      form = {
        id: item.id,
        title: item.title,
        start: item.start,
        end: item.end,
        chapters: item.chapters.map((c) => ({ name: c.name, from: String(c.from), to: String(c.to) })),
        paste: '',
        message: null,
        promptShown: false,
      };
    } else {
      const base = parseDateKey(todayKey);
      const end = toDateKey(new Date(base.getFullYear(), base.getMonth(), base.getDate() + DEFAULT_PERIOD_DAYS));
      form = { id: null, title: '', start: todayKey, end, chapters: [{ name: '', from: '', to: '' }], paste: '', message: null, promptShown: false };
    }
    go({ name: 'form' });
  }

  const formInput = () => ({
    title: form.title,
    start: form.start,
    end: form.end,
    chapters: form.chapters.map((c) => ({ name: c.name, from: toNumber(c.from), to: toNumber(c.to) })),
  });

  function importPasted() {
    const result = parseStudyImport(form.paste);
    if (result.ok) {
      form.chapters = result.chapters.map((c) => ({ name: c.name, from: String(c.from), to: String(c.to) }));
      form.message = { error: false, text: t('studyImportOk', { count: count(result.chapters.length) }) };
    } else {
      const { reason, line } = result.error;
      form.message = { error: true, text: t(IMPORT_ERRORS[reason], { line: line ?? '' }) };
    }
    pendingFocus = '[data-study-message]';
    render();
  }

  async function copyPrompt() {
    try {
      await copyText(studyPrompt());
      form.message = { error: false, text: t('studyCopied') };
      form.promptShown = false;
    } catch {
      // コピーできない環境では、文を入力欄に出して、自分でコピーしてもらう
      form.message = { error: true, text: t('studyCopyFailed') };
      form.promptShown = true;
    }
    pendingFocus = '[data-study-message]';
    render();
  }

  function saveForm() {
    const input = formInput();
    const isNew = form.id === null;
    if (!isNew && !findItem(form.id)) {
      form = null;
      return go({ name: 'list' });
    }
    if (isNew && items().length >= MAX_ITEMS) {
      form.message = { error: true, text: t('studyErrorFull') };
    } else {
      const made = isNew ? makeItem(input, nextStudyId(items())) : updateItem(findItem(form.id), input);
      if (made.ok) {
        const next = isNew ? [...items(), made.item] : items().map((item) => (item.id === made.item.id ? made.item : item));
        setStudy({ items: next });
        form = null;
        openItem(made.item.id);
        return;
      }
      form.message = { error: true, text: t(SAVE_ERRORS[made.reason]) };
    }
    pendingFocus = '[data-study-message]';
    render();
  }

  function renderForm() {
    const wrap = h('form', 'study-form');
    wrap.noValidate = true;
    wrap.addEventListener('submit', (e) => {
      e.preventDefault();
      saveForm();
    });
    wrap.append(heading(t(form.id === null ? 'studyFormNew' : 'studyFormEdit')));

    wrap.append(field(t('studyName'), textInput(form.title, (v) => { form.title = v; }, { maxLength: MAX_TITLE_LENGTH })));
    const period = h('div', 'field-row two');
    period.append(
      field(t('studyStart'), textInput(form.start, (v) => { form.start = v; }, { type: 'date' })),
      field(t('studyEnd'), textInput(form.end, (v) => { form.end = v; }, { type: 'date' })),
    );
    wrap.append(period);

    // AI の答えの貼り付け
    const paste = h('textarea', 'text-input study-paste');
    paste.rows = 5;
    paste.value = form.paste;
    paste.addEventListener('input', () => { form.paste = paste.value; });
    const importButtons = h('div', 'form-actions-start');
    importButtons.append(
      button('secondary small', t('studyImportRead'), importPasted),
      button('secondary small', t('studyCopyPrompt'), copyPrompt),
    );
    wrap.append(field(t('studyPaste'), paste), importButtons);
    if (form.promptShown) {
      const box = h('textarea', 'text-input study-paste');
      box.rows = 6;
      box.readOnly = true;
      box.value = studyPrompt();
      wrap.append(field(t('studyPromptLabel'), box));
    }
    if (form.message) {
      const message = h('p', form.message.error ? 'hint form-error' : 'hint', form.message.text);
      message.dataset.studyMessage = '';
      message.tabIndex = -1;
      message.setAttribute('role', form.message.error ? 'alert' : 'status');
      wrap.append(message);
    }

    // 章の行
    const chapters = h('fieldset', 'study-chapters');
    chapters.append(h('legend', 'hint', t('studyChapters')));
    form.chapters.forEach((chapter, i) => {
      const row = h('div', 'study-chapter-row');
      row.dataset.chapterRow = String(i);
      row.append(
        field(t('studyChapterName'), textInput(chapter.name, (v) => { chapter.name = v; }, { maxLength: MAX_TITLE_LENGTH })),
        field(t('studyChapterFrom'), numberInput(chapter.from, (v) => { chapter.from = v; })),
        field(t('studyChapterTo'), numberInput(chapter.to, (v) => { chapter.to = v; })),
      );
      const remove = button('secondary small', '×', () => {
        form.chapters.splice(i, 1);
        pendingFocus = '[data-study-add-chapter]';
        render();
      });
      remove.setAttribute('aria-label', t('studyChapterRemove', { n: i + 1 }));
      row.append(remove);
      chapters.append(row);
    });
    const addChapter = button('secondary small', t('studyChapterAdd'), () => {
      form.chapters.push({ name: '', from: '', to: '' });
      pendingFocus = `[data-chapter-row="${form.chapters.length - 1}"] input`;
      render();
    });
    addChapter.dataset.studyAddChapter = '';
    addChapter.disabled = form.chapters.length >= MAX_CHAPTERS;
    chapters.append(addChapter);
    wrap.append(chapters);

    const actions = h('div', 'form-actions');
    const start = h('div', 'form-actions-start');
    if (form.id !== null) {
      const del = button('secondary small danger', t('studyDelete'), () => {
        const item = findItem(form.id);
        if (!item || !confirm(t('studyConfirmDelete', { name: item.title }))) return;
        form = null;
        view = { name: 'list' };
        pendingFocus = 'heading';
        setStudy({ items: items().filter((i) => i.id !== item.id) });
      });
      start.append(del);
    }
    const end = h('div', 'form-actions-end');
    const cancel = button('secondary small', t('cancel'), () => {
      const id = form.id;
      form = null;
      if (id && findItem(id)) openItem(id);
      else go({ name: 'list' });
    });
    const submit = h('button', 'secondary small primary-small', t('save'));
    submit.type = 'submit';
    end.append(cancel, submit);
    actions.append(start, end);
    wrap.append(actions);
    return wrap;
  }

  // --- 項目の画面 ---

  function openItem(id) {
    const item = findItem(id);
    if (!item) return go({ name: 'list' });
    const todayKey = today();
    const anchor = parseDateKey(todayKey >= item.start && todayKey <= item.end ? todayKey : item.start);
    const suggestion = suggestRange(item, todayKey);
    itemView = {
      month: { year: anchor.getFullYear(), month: anchor.getMonth() },
      selected: null,
      log: { date: todayKey, from: suggestion ? String(suggestion.from) : '', to: suggestion ? String(suggestion.to) : '', error: null },
    };
    go({ name: 'item', id });
  }

  function renderItem(item, todayKey) {
    const wrap = h('div', 'study-item');
    const top = h('div', 'study-item-top');
    top.append(
      button('secondary small', t('studyBack'), () => go({ name: 'list' })),
      button('secondary small', t('studyEdit'), () => openForm(item)),
    );
    wrap.append(top, heading(item.title), h('p', 'hint', periodText(item)));

    const total = totalProblems(item);
    const solved = solvedTotal(item);
    const overall = t('studyProgressCount', { solved: count(solved), total: count(total) });
    wrap.append(bar(solved, total, overall), h('p', 'study-card-count', overall), h('p', 'study-quota', quotaText(item, todayKey)));

    // 章ごとの進み具合
    const chapters = h('div', 'study-chapter-bars');
    for (const c of chapterProgress(item)) {
      const text = t('studyChapterProgress', { name: c.name, solved: count(c.solved), total: count(c.total) });
      const block = h('div', 'study-chapter-bar');
      block.append(h('span', 'hint', text), bar(c.solved, c.total, text));
      chapters.append(block);
    }
    wrap.append(chapters, renderCalendar(item, todayKey), renderLog(item, todayKey), renderLogList(item));
    return wrap;
  }

  function renderCalendar(item, todayKey) {
    const { year, month } = itemView.month;
    const section = h('section', 'study-calendar');
    const nav = h('div', 'month-nav');
    const shift = (delta) => {
      const d = new Date(year, month + delta, 1);
      itemView.month = { year: d.getFullYear(), month: d.getMonth() };
      pendingFocus = null;
      render();
    };
    const prev = button('icon-button', '', () => shift(-1));
    prev.setAttribute('aria-label', t('monthPrev'));
    prev.append(chevron('M15 6l-6 6 6 6'));
    const next = button('icon-button', '', () => shift(1));
    next.setAttribute('aria-label', t('monthNext'));
    next.append(chevron('M9 6l6 6-6 6'));
    const title = h('h4', 'month-title', formatDate(new Date(year, month, 1), { year: 'numeric', month: 'long' }));
    title.setAttribute('aria-live', 'polite');
    nav.append(prev, title, next);

    // 曜日の行 (日曜始まり。2026-10-04 は日曜日)
    const weekdays = Array.from({ length: 7 }, (_, i) => {
      const cell = h('div', 'weekday', formatDate(new Date(2026, 9, 4 + i), { weekday: 'narrow' }));
      cell.classList.toggle('sun', i === 0);
      cell.classList.toggle('sat', i === 6);
      cell.setAttribute('aria-hidden', 'true');
      return cell;
    });
    const days = monthDays(year, month).map(({ key, day, inMonth }) => {
      const plan = dayPlan(item, key);
      const cell = h('button', 'day-cell', String(day));
      cell.type = 'button';
      cell.dataset.date = key;
      cell.classList.toggle('outside', !inMonth);
      cell.classList.toggle('today', key === todayKey);
      cell.classList.toggle('study-in-period', plan.inPeriod);
      cell.classList.toggle('study-rest', plan.inPeriod && plan.rest);
      cell.classList.toggle('has-events', plan.solved > 0);
      cell.setAttribute('aria-selected', String(key === itemView.selected));
      const states = [];
      if (plan.inPeriod && plan.rest) states.push(t('studyMarkRest'));
      if (plan.solved > 0) states.push(t('studyMarkSolved', { count: count(plan.solved) }));
      cell.setAttribute('aria-label', [dateText(key, { month: 'long', day: 'numeric', weekday: 'long' }), ...states].join(', '));
      cell.addEventListener('click', () => {
        itemView.selected = key;
        pendingFocus = `[data-date="${key}"]`;
        render();
      });
      return cell;
    });
    const grid = h('div', 'month-grid');
    grid.append(...weekdays, ...days);
    section.append(h('h4', 'study-subheading', t('studyCalendar')), nav, grid, h('p', 'hint', t('studyCalendarHint')));

    // 選んだ日の情報と、休日の切り替え
    if (itemView.selected) {
      const key = itemView.selected;
      const plan = dayPlan(item, key);
      const info = h('div', 'study-day-info');
      info.append(h('p', '', dateText(key, { month: 'long', day: 'numeric', weekday: 'short' })));
      if (!plan.inPeriod) {
        info.append(h('p', 'hint', t('studyDayOutside')));
      } else {
        info.append(h('p', 'hint', plan.rest ? t('studyDayRestInfo') : t('studyDaySolvedInfo', { count: count(plan.solved) })));
        info.append(button('secondary small', t(plan.rest ? 'studyRestOff' : 'studyRestOn'), () => {
          replaceItem(toggleRestDay(item, key));
        }));
      }
      section.append(info);
    }
    return section;
  }

  function chevron(path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', path);
    svg.append(p);
    return svg;
  }

  function renderLog(item, todayKey) {
    const log = itemView.log;
    const el = h('form', 'study-log');
    el.noValidate = true;
    el.addEventListener('submit', (e) => {
      e.preventDefault();
      const from = toNumber(log.from);
      const to = toNumber(log.to);
      if (!log.date || !Number.isInteger(from) || !Number.isInteger(to) || from < 1 || from > to) {
        log.error = t('studyLogInvalid');
      } else {
        const next = addProgress(item, { date: log.date, from, to });
        if (next === null) {
          log.error = t('studyLogOutside');
        } else {
          // 入れたあとは、次の初めの値を出し直す
          const suggestion = suggestRange(next, todayKey);
          log.from = suggestion ? String(suggestion.from) : '';
          log.to = suggestion ? String(suggestion.to) : '';
          log.error = null;
          pendingFocus = null;
          replaceItem(next);
          return;
        }
      }
      pendingFocus = '[data-study-log-error]';
      render();
    });
    el.append(h('h4', 'study-subheading', t('studyLogTitle')));
    el.append(field(t('studyLogDate'), textInput(log.date, (v) => { log.date = v; }, { type: 'date' })));
    const row = h('div', 'field-row two');
    row.append(
      field(t('studyLogFrom'), numberInput(log.from, (v) => { log.from = v; })),
      field(t('studyLogTo'), numberInput(log.to, (v) => { log.to = v; })),
    );
    el.append(row);
    if (log.error) {
      const error = h('p', 'hint form-error', log.error);
      error.dataset.studyLogError = '';
      error.tabIndex = -1;
      error.setAttribute('role', 'alert');
      el.append(error);
    }
    const submit = h('button', 'secondary small primary-small', t('studyLogAdd'));
    submit.type = 'submit';
    el.append(submit);
    return el;
  }

  function renderLogList(item) {
    const section = h('section', 'study-log-list');
    section.append(h('h4', 'study-subheading', t('studyLogListTitle')));
    if (item.done.length === 0) {
      section.append(h('p', 'hint', t('studyLogEmpty')));
      return section;
    }
    // 新しい日が上。同じ日は、あとに入れたものが上
    const rows = item.done.map((d, index) => ({ d, index }));
    rows.sort((a, b) => (a.d.date === b.d.date ? b.index - a.index : a.d.date < b.d.date ? 1 : -1));
    const ul = h('ul', 'study-log-items');
    for (const { d, index } of rows) {
      const text = t('studyLogItem', { date: dateText(d.date), from: count(d.from), to: count(d.to) });
      const li = h('li', 'study-log-item');
      const remove = button('secondary small', '×', () => {
        pendingFocus = null;
        replaceItem(removeProgress(item, index));
      });
      remove.setAttribute('aria-label', t('studyLogRemove', { range: text }));
      li.append(h('span', '', text), remove);
      ul.append(li);
    }
    section.append(ul);
    return section;
  }

  // --- 全体 ---

  // 画面を描き直す。今日の日付は、描き直すたびに取る
  function render() {
    const todayKey = today();
    let content;
    if (view.name === 'form' && form) {
      content = renderForm();
    } else if (view.name === 'item' && findItem(view.id) && itemView) {
      content = renderItem(findItem(view.id), todayKey);
    } else {
      view = { name: 'list' };
      const wrap = h('div', 'study-root');
      wrap.append(heading(t('study')), renderList(todayKey));
      content = wrap;
    }
    root.replaceChildren(content);
    if (pendingFocus) {
      const target = pendingFocus === 'heading' ? root.querySelector('[data-study-heading]') : root.querySelector(pendingFocus);
      target?.focus();
    }
    pendingFocus = null;
  }

  return { render };
}
