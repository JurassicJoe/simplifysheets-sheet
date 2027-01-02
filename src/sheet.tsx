// SPDX-License-Identifier: GPL-3.0 (version 3. Whether later versions apply too is still to be confirmed)
// "Try it" and quiz island. One useReducer holds all UI state. The engine
// (HyperFormula) lives in a ref and is imported only when the learner interacts.
// All page content (dataset, quiz, hints) arrives in the `data` prop.

import { useReducer, useRef, useEffect, useLayoutEffect, useMemo } from 'preact/hooks';
import type { TargetedEvent, TargetedKeyboardEvent, TargetedPointerEvent } from 'preact';
import { colorTokens, distinctRefs } from './core/colors.ts';
import { parseRef, rangeName, cellName, indexToCol, type Pos, type Rect } from './core/ranges.ts';
import { cellText, displayValue, hiddenNote, hiddenRuns, isError, isFormatted, isSpaceOnly, layoutOf, listOf, type Cell, type DataValue, type SheetData } from './core/data.ts';
import { grade } from './core/grade.ts';
import type { Engine, Run } from './engine.ts';

/** Same on every page, so it lives in the bundle rather than in page data. */
export const LICENCE_URL = '/licence';

type EngineStatus = 'idle' | 'loading' | 'ready' | 'error';

/** pass is null when the answer was not checked. */
type Feedback = { pass: boolean | null; message: string };

interface State {
  draft: string;
  /** Caret position to apply after the next render, with a counter so repeats still apply. */
  caret: { pos: number; n: number } | null;
  engine: EngineStatus;
  live: boolean;
  active: Pos;
  kbAnchor: Pos | null;
  anchor: Pos | null;
  lastInsert: { start: number; end: number } | null;
  rangeMode: 0 | 1 | 2; // 0 off, 1 waiting for first cell, 2 waiting for last cell
  announce: { text: string; n: number };
  quiz: number;
  feedback: Feedback | null;
  checkPending: boolean;
}

type Action =
  | { type: 'hydrated' }
  | { type: 'input'; value: string }
  | { type: 'engine'; status: EngineStatus }
  | { type: 'insert'; pos: Pos; to?: Pos; selStart: number; selEnd: number; extend: boolean }
  | { type: 'move'; pos: Pos; shift: boolean }
  | { type: 'rangeMode' }
  | { type: 'announce'; text: string }
  | { type: 'quiz'; index: number }
  | { type: 'check' }
  | { type: 'graded'; result: Feedback };

const NOT_LOADED = 'Not checked, because the calculator did not load. Your formula is kept. Press Check answer to try again.';
/** A check is for the formula and question on screen, so changing either one drops it. */
const unchecked = { feedback: null, checkPending: false };
const say = (s: State, text: string) => ({ text, n: s.announce.n + 1 });

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case 'hydrated':
      return { ...s, live: true };
    case 'input':
      // Typing owns the caret, so drop any pending caret move from an earlier insert.
      return { ...s, draft: a.value, caret: null, lastInsert: null, anchor: null, ...unchecked };
    case 'engine':
      // A check was waiting for a calculator that never came. Say so, and let the learner press the button again.
      return a.status === 'error' && s.checkPending
        ? { ...s, engine: a.status, checkPending: false, feedback: { pass: null, message: NOT_LOADED }, announce: say(s, NOT_LOADED) }
        : { ...s, engine: a.status };
    case 'move':
      return { ...s, active: a.pos, kbAnchor: a.shift ? (s.kbAnchor ?? s.active) : null };
    case 'rangeMode':
      return {
        ...s,
        rangeMode: s.rangeMode ? 0 : 1,
        announce: say(s, s.rangeMode ? 'Range mode off.' : 'Range mode on. Tap the first cell, then the last cell.'),
      };
    case 'announce':
      return { ...s, announce: say(s, a.text) };
    case 'quiz':
      return { ...s, quiz: a.index, ...unchecked };
    case 'check':
      return { ...s, checkPending: true, feedback: null };
    case 'graded':
      return { ...s, feedback: a.result, checkPending: false, announce: say(s, a.result.message) };
    case 'insert': {
      if (a.extend && s.lastInsert && s.anchor) {
        const ref = rangeName(s.anchor, a.pos);
        const { start, end } = s.lastInsert;
        const draft = s.draft.slice(0, start) + ref + s.draft.slice(end);
        return {
          ...s, draft, active: a.pos, rangeMode: 0, kbAnchor: null,
          lastInsert: { start, end: start + ref.length },
          caret: { pos: start + ref.length, n: (s.caret?.n ?? 0) + 1 },
          announce: say(s, `Inserted ${ref}`), ...unchecked,
        };
      }
      const ref = a.to ? rangeName(a.pos, a.to) : cellName(a.pos.c, a.pos.r);
      const prefix = s.draft === '' ? '=' : '';
      // As in Sheets: with the cursor still right after the last reference put in, another cell takes its place.
      // Typing clears lastInsert, so a comma or an operator starts a new reference.
      const last = s.lastInsert && a.selStart === a.selEnd && a.selEnd === s.lastInsert.end ? s.lastInsert : null;
      const start = last ? last.start : Math.min(a.selStart, a.selEnd) + prefix.length;
      const base = prefix + s.draft;
      const draft = base.slice(0, start) + ref + base.slice(last ? last.end : Math.max(a.selStart, a.selEnd) + prefix.length);
      return {
        ...s, draft, active: a.to ?? a.pos, anchor: a.pos, kbAnchor: null,
        rangeMode: s.rangeMode === 1 ? 2 : 0,
        lastInsert: { start, end: start + ref.length },
        caret: { pos: start + ref.length, n: (s.caret?.n ?? 0) + 1 },
        announce: say(s, last ? `Changed ${s.draft.slice(last.start, last.end)} to ${ref}` : `Inserted ${ref}`), ...unchecked,
      };
    }
  }
}

// One engine module for every island on the page.
let enginePromise: Promise<typeof import('./engine.ts')> | null = null;
// A failed download is forgotten, so the next try asks again.
const loadEngine = () => (enginePromise ??= import('./engine.ts').catch((e: unknown) => { enginePromise = null; throw e; }));

const showResult = (v: Cell | undefined): string =>
  v === undefined || v === null ? '' : typeof v === 'object' ? cellText(v) : displayValue(v as DataValue);

const isErr = isError;
const inRect = (r: Rect, c: number, row: number) => c >= r.c1 && c <= r.c2 && row >= r.r1 && row <= r.r2;

export interface Props {
  id: string;
  mode: 'try' | 'quiz';
  data: SheetData;
}

/** A dot on each extra space and an arrow for each line break, so two cells that differ do not look the same. Styles are in the page's CSS. */
const marked = (text: string) => (hiddenNote(text) ? hiddenRuns(text).map((r, i) => (r.hidden ? <span key={i} class={r.hidden === 'space' ? 'sp' : 'nl'}>{r.text}</span> : r.text)) : text);

export default function SheetIsland({ id, mode, data }: Props) {
  const L = layoutOf(data);
  const resultLetter = indexToCol(L.resultCol);
  const topCell = `${resultLetter}${L.firstRow}`;
  const lastCell = `${resultLetter}${L.lastRow}`;
  const inputId = `${id}-formula`;

  const [state, dispatch] = useReducer(reducer, inputId, (iid: string): State => ({
    // Read whatever the learner typed before the island started, so we never overwrite it.
    draft: typeof document !== 'undefined' ? ((document.getElementById(iid) as HTMLInputElement | null)?.value ?? '') : '',
    caret: null,
    engine: 'idle',
    live: false,
    active: { c: 0, r: 1 },
    kbAnchor: null,
    anchor: null,
    lastInsert: null,
    rangeMode: 0,
    announce: { text: '', n: 0 },
    quiz: 0,
    feedback: null,
    checkPending: false,
  }));
  const inputRef = useRef<HTMLInputElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const dragRef = useRef(false);
  const touchRef = useRef<{ id: number; x: number; y: number } | null>(null);
  const loadingRef = useRef(false);

  const ensureEngine = () => {
    if (engineRef.current || loadingRef.current) return;
    loadingRef.current = true;
    dispatch({ type: 'engine', status: 'loading' });
    loadEngine()
      .then((m) => {
        engineRef.current = m.createEngine(data);
        dispatch({ type: 'engine', status: 'ready' });
      })
      .catch(() => {
        loadingRef.current = false;
        dispatch({ type: 'engine', status: 'error' });
      });
  };

  useEffect(() => {
    dispatch({ type: 'hydrated' });
    // The learner may have typed between the first read and now.
    const v = inputRef.current?.value ?? '';
    if (v !== state.draft) dispatch({ type: 'input', value: v });
    if (v) ensureEngine();
    const up = () => (dragRef.current = false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, at startup, to keep what the learner typed before hydration
  }, []);

  // A question or an example with one answer keeps the formula in one cell. Everything else is filled down.
  const one = mode === 'quiz' ? !!data.quiz[state.quiz]?.one : data.tryAs === 'one', spill = mode === 'quiz' ? !!data.quiz[state.quiz]?.spill : data.tryAs === 'spill';
  const run = useMemo<Run | null>(
    () => (state.engine === 'ready' && engineRef.current && state.draft ? engineRef.current.run(state.draft, one) : null),
    [state.draft, state.engine, one],
  );
  const results = run?.cells ?? null;
  const refused = run?.refused ?? null;

  // Grade once the engine is ready, if the learner pressed Check while it loaded.
  useEffect(() => {
    if (!state.checkPending || state.engine !== 'ready' || !engineRef.current) return;
    const task = data.quiz[state.quiz]!;
    dispatch({ type: 'graded', result: refused ? { pass: null, message: `Not checked. ${refused}` } : grade(task, state.draft, results ?? [], L.firstRow) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page data and layout never change after the first render
  }, [state.checkPending, state.engine, state.draft, state.quiz]);

  /** One short sentence after "E2 shows X." Kept short so the status fits in two lines on a phone. */
  const resultHint = (rs: Cell[] | null): string => {
    const first = rs?.[0];
    if (isErr(first)) return data.hints[first.error] ?? data.hints['other'] ?? 'Check the formula.';
    const errs = rs?.filter(isErr).length ?? 0;
    const filled = run?.refused !== null || run.how === 'one' ? '' : run.how === 'spill' ? `The formula fills ${topCell} to ${resultLetter}${L.firstRow + run.cells.length - 1}.` : `Filled down to ${lastCell}.`;
    return errs ? `${filled} ${errs} ${errs === 1 ? 'row shows an error' : 'rows show errors'}.` : filled;
  };

  // Announce the result after typing pauses, not on every key.
  useEffect(() => {
    if (!run || mode === 'quiz') return;
    const t = setTimeout(() => {
      dispatch({ type: 'announce', text: refused ?? `${topCell} shows ${showResult(results?.[0]) || 'blank'}. ${resultHint(results)}` });
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resultHint and topCell come from page data that never changes
  }, [run, mode]);

  const syncScroll = () => {
    if (mirrorRef.current && inputRef.current) mirrorRef.current.scrollLeft = inputRef.current.scrollLeft;
  };

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (el && state.caret) el.setSelectionRange(state.caret.pos, state.caret.pos);
  }, [state.caret]);

  useLayoutEffect(syncScroll, [state.draft, state.caret]);

  // Keep keyboard focus on the active cell while the grid has focus.
  useLayoutEffect(() => {
    const g = gridRef.current;
    if (!g || !g.contains(document.activeElement)) return;
    const cell = g.querySelector<HTMLElement>(`[data-cell="${state.active.c}-${state.active.r}"]`);
    if (cell && cell !== document.activeElement) cell.focus();
  }, [state.active]);

  const selection = () => {
    const el = inputRef.current;
    const len = state.draft.length;
    return { selStart: el?.selectionStart ?? len, selEnd: el?.selectionEnd ?? len };
  };

  const onInput = (e: TargetedEvent<HTMLInputElement>) => {
    dispatch({ type: 'input', value: e.currentTarget.value });
    ensureEngine();
  };

  const onCellPointerDown = (e: TargetedPointerEvent<HTMLTableCellElement>, pos: Pos) => {
    // Keep focus in the formula bar: the learner keeps typing after the click.
    e.preventDefault();
    ensureEngine();
    // A finger on a cell may be the start of a scroll, so a touch inserts when it lifts without having moved.
    if (e.pointerType !== 'mouse') { touchRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
    dispatch({ type: 'insert', pos, extend: e.shiftKey || state.rangeMode === 2, ...selection() });
    dragRef.current = true;
  };

  const onCellPointerUp = (e: TargetedPointerEvent<HTMLTableCellElement>, pos: Pos) => {
    const t = touchRef.current;
    touchRef.current = null;
    if (t?.id === e.pointerId && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10) dispatch({ type: 'insert', pos, extend: state.rangeMode === 2, ...selection() });
  };

  const onCellPointerEnter = (pos: Pos) => {
    if (dragRef.current) dispatch({ type: 'insert', pos, extend: true, ...selection() });
  };

  const onGridKeyDown = (e: TargetedKeyboardEvent<HTMLTableElement>) => {
    const { c, r } = state.active;
    const moves: Record<string, Pos> = {
      ArrowUp: { c, r: Math.max(0, r - 1) },
      ArrowDown: { c, r: Math.min(L.gridRows - 1, r + 1) },
      ArrowLeft: { c: Math.max(0, c - 1), r },
      ArrowRight: { c: Math.min(L.gridCols - 1, c + 1), r },
      Home: { c: 0, r },
      End: { c: L.gridCols - 1, r },
    };
    const to = moves[e.key];
    if (to) {
      e.preventDefault();
      dispatch({ type: 'move', pos: to, shift: e.shiftKey });
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      ensureEngine();
      dispatch({ type: 'insert', pos: state.kbAnchor ?? state.active, to: state.active, extend: false, ...selection() });
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      inputRef.current?.focus();
    }
  };

  // Colour each distinct reference and outline its cells in the same colour.
  const isFormula = state.draft.startsWith('=');
  const tokens = isFormula ? colorTokens(state.draft) : [];
  const rects = isFormula
    ? distinctRefs(state.draft).flatMap((d) => {
        const rect = parseRef(d.key, L.gridCols, L.gridRows);
        return rect ? [{ rect, colorIndex: d.colorIndex }] : [];
      })
    : [];

  const cellStyle = (c: number, r: number): { style?: string; cr?: string } => {
    const hits = rects.filter((x) => inRect(x.rect, c, r));
    if (!hits.length) return {};
    const shadows: string[] = [];
    for (const { rect, colorIndex } of hits) {
      const v = `var(--cr-${colorIndex})`;
      if (r === rect.r1) shadows.push(`inset 0 2px 0 ${v}`);
      if (r === rect.r2) shadows.push(`inset 0 -2px 0 ${v}`);
      if (c === rect.c1) shadows.push(`inset 2px 0 0 ${v}`);
      if (c === rect.c2) shadows.push(`inset -2px 0 0 ${v}`);
    }
    const bg = `color-mix(in srgb, var(--cr-${hits[0]!.colorIndex}) 14%, #fff)`;
    return { style: `${shadows.length ? `box-shadow:${shadows.join(',')};` : ''}background:${bg}`, cr: hits.map((h) => h.colorIndex).join(' ') };
  };

  const kbRect =
    state.kbAnchor && (state.kbAnchor.c !== state.active.c || state.kbAnchor.r !== state.active.r)
      ? parseRef(rangeName(state.kbAnchor, state.active), L.gridCols, L.gridRows)
      : null;

  const valueAt = (c: number, r: number): { text: string; cls: string } => {
    if (r === 0) return { text: c === L.resultCol ? data.resultHeader : (data.headers[c] ?? ''), cls: 'hdr' };
    if (c === L.resultCol) {
      const v = results?.[r - 1];
      return { text: showResult(v), cls: `res${isErr(v) ? ' err' : typeof v === 'number' || isFormatted(v) ? ' num' : typeof v === 'boolean' ? ' bool' : ''}` };
    }
    const v = data.rows[r - 1]?.[c] ?? null;
    if (isErr(v)) return { text: v.error, cls: 'err' };
    if (isFormatted(v)) return { text: v.f, cls: 'num' };
    // A space-only cell looks empty in a sheet. Mark it so the learner can see it is not blank.
    if (isSpaceOnly(v)) return { text: '', cls: 'ws' };
    return { text: displayValue(v), cls: typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : '' };
  };

  // Keep these identical to the build-time fallback (SheetFallback.astro) for the idle state.
  const statusText =
    state.engine === 'idle' ? 'Calculator loads when you start typing or tap a cell.'
    : state.engine === 'loading' ? 'Loading the calculator. Keep typing.'
    : state.engine === 'error' ? 'Calculator failed to load. Your formula is kept.'
    : !state.draft ? 'Calculator ready. Type a formula starting with =.'
    : !isFormula ? 'Plain text, not a formula. Start with =.'
    : refused ? refused
    : null;

  const task = data.quiz[state.quiz];
  const helpId = `${id}-help`;

  return (
    <div class="sheet-island" data-island={mode}>
      {mode === 'quiz' && (
        <fieldset class="quiz-q">
          <legend>Pick a question</legend>
          {data.quiz.map((q, i) => (
            <label key={q.id}>
              <input
                type="radio"
                name={`${id}-q`}
                value={q.id}
                checked={state.quiz === i}
                onChange={() => dispatch({ type: 'quiz', index: i })}
              />
              <span>
                <strong>Question {i + 1}.</strong> {q.prompt}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <p class="help" id={helpId}>
        Type in the formula bar. It goes in {topCell}{one ? '' : spill ? '. Sheets fills in the cells below it by itself' : ` and fills down to ${lastCell}`}. Click or tap a cell to insert its
        reference where your cursor is. Tap another cell to change it, or type a comma or + first to add one. With a keyboard, Tab into the grid, use the arrow keys (Shift for a range),
        press Enter to insert, and Escape to go back.
      </p>
      <div class="bar">
        {/* The formula always lives in the top result cell, so the name box stays there while cells are clicked. */}
        <span class="name-box" aria-hidden="true" data-namebox>{topCell}</span>
        <label class="bar-label" for={inputId}>
          <span aria-hidden="true">fx</span>
          <span class="sr-only">{mode === 'quiz' ? `Your answer for question ${state.quiz + 1}, in ${topCell}` : `Formula for ${topCell}`}</span>
        </label>
        <div class={`bar-field${state.live ? ' is-live' : ''}`}>
          <div class="bar-mirror formula-font" aria-hidden="true" ref={mirrorRef} data-mirror>
            {isFormula ? tokens.map((t, i) => (t.cls ? <span key={i} class={t.cls}>{t.text}</span> : t.text)) : state.draft}
          </div>
          <input
            ref={inputRef}
            id={inputId}
            class="formula-font"
            type="text"
            value={state.draft}
            onInput={onInput}
            onFocus={ensureEngine}
            onScroll={syncScroll}
            onKeyUp={syncScroll}
            onSelect={syncScroll}
            placeholder={mode === 'quiz' ? data.placeholder.quiz : data.placeholder.try}
            autocomplete="off"
            autocapitalize="off"
            autocorrect="off"
            spellcheck={false}
            enterkeyhint="done"
            aria-describedby={helpId}
          />
        </div>
      </div>
      <p class={`status${refused ? ' refused' : ''}`} aria-hidden={statusText ? undefined : 'true'}>
        {statusText ?? (
          <>
            {topCell} shows <strong>{showResult(results?.[0]) || '(blank)'}</strong>. {resultHint(results)}
          </>
        )}
      </p>
      <div class="grid-wrap">
        <table class="grid" role="grid" aria-label={data.gridLabel} aria-describedby={helpId} ref={gridRef} onKeyDown={onGridKeyDown}>
          <colgroup>
            <col class="rh" />
            {Array.from({ length: L.gridCols }, (_, c) => (
              <col key={c} class={`c${c}`} style={data.colWidths?.[c] ? `width:${data.colWidths[c]}%` : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Row</span></th>
              {Array.from({ length: L.gridCols }, (_, c) => (
                <th scope="col" key={c}>{indexToCol(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: L.gridRows }, (_, r) => (
              <tr key={r}>
                <th scope="row">{r + 1}</th>
                {Array.from({ length: L.gridCols }, (_, c) => {
                  const { text, cls } = valueAt(c, r);
                  const { style, cr } = cellStyle(c, r);
                  const isActive = state.active.c === c && state.active.r === r;
                  const inKb = kbRect ? inRect(kbRect, c, r) : false;
                  const name = cellName(c, r);
                  return (
                    <td
                      key={c}
                      role="gridcell"
                      class={`${cls}${isActive ? ' active' : ''}`}
                      style={inKb ? `${style ?? ''};outline:2px solid var(--focus);outline-offset:-2px` : style}
                      data-cell={`${c}-${r}`}
                      data-ref={name}
                      data-cr={cr}
                      tabIndex={isActive ? 0 : -1}
                      aria-selected={inKb || isActive ? 'true' : 'false'}
                      aria-label={`${name}, ${cls === 'ws' ? 'a space only, not blank' : (text || 'blank') + hiddenNote(text)}`}
                      onPointerDown={(e) => onCellPointerDown(e, { c, r })}
                      onPointerUp={(e) => onCellPointerUp(e, { c, r })}
                      onPointerCancel={() => { touchRef.current = null; }}
                      onPointerEnter={() => onCellPointerEnter({ c, r })}
                    >
                      {cls === 'ws' ? <span class="ws-mark" aria-hidden="true">(space)</span> : c === L.resultCol && r > 0 && text ? <span class="out">{marked(text)}</span> : marked(text)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="tools">
        <button type="button" aria-pressed={state.rangeMode ? 'true' : 'false'} onClick={() => dispatch({ type: 'rangeMode' })}>
          Select a range
        </button>
        {mode === 'quiz' && (
          <button
            type="button"
            class="quiz-check"
            onClick={() => {
              ensureEngine();
              dispatch({ type: 'check' });
            }}
          >
            Check answer
          </button>
        )}
        <a class="legal" href={LICENCE_URL}>Licence and source (GPLv3)</a>
      </div>
      {mode === 'quiz' && (
        <p class={`feedback${state.feedback ? (state.feedback.pass === null ? '' : state.feedback.pass ? ' pass' : ' fail') : ''}`} data-feedback>
          {state.checkPending
            ? 'Checking…'
            : state.feedback
              ? state.feedback.message
              : `Question ${state.quiz + 1}: ${task?.prompt ?? ''} ${one ? 'There is one answer' : 'Your formula is checked row by row'}, and it must use ${listOf(task?.requiredFunctions ?? [])}.`}
        </p>
      )}
      <p class="sr-only" role="status" aria-live="polite" data-announce>
        {state.announce.text}
        {state.announce.n % 2 ? ' ' : ''}
      </p>
    </div>
  );
}
