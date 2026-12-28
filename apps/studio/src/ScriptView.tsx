// The code field. It loads only when somebody opens a script.

import {
  autocompletion,
  type CompletionContext,
  completionKeymap,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  HighlightStyle,
  indentUnit,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import {
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutterLineClass,
  highlightActiveLine,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import type { Diagnostic } from "@jamlong/schema-types";
import { tags } from "@lezer/highlight";
import { type Ref, useEffect, useImperativeHandle, useRef } from "react";
import { text } from "./strings";

export interface ScriptHandle {
  goTo: (line: number) => void;
  insert: (word: string) => void;
}

const colors = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--plum)", fontWeight: "600" },
  { tag: tags.string, color: "var(--out)" },
  { tag: tags.number, color: "var(--in)" },
  { tag: tags.comment, color: "var(--mute)", fontStyle: "italic" },
]);

const look = EditorView.theme({
  "&": { height: "100%", background: "var(--field)", color: "var(--ink)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { font: "13px/1.6 var(--mono)" },
  ".cm-content": { caretColor: "var(--ink)" },
  ".cm-cursor": { borderLeftColor: "var(--ink)" },
  ".cm-gutters": {
    background: "var(--panel)",
    color: "var(--mute)",
    border: "0",
  },
  ".cm-activeLine": { background: "transparent" },
  "&.cm-focused .cm-activeLine": {
    background: "color-mix(in srgb, var(--pick) 45%, transparent)",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection":
    { background: "color-mix(in srgb, var(--in) 30%, transparent)" },
  ".cm-line.bad": {
    background: "color-mix(in srgb, var(--err) 14%, transparent)",
  },
  ".cm-gutterElement.bad": { color: "var(--err)", fontWeight: "700" },
  ".cm-tooltip": {
    background: "var(--panel)",
    color: "var(--ink)",
    border: "1px solid var(--line)",
  },
  ".cm-tooltip-autocomplete ul li[aria-selected]": {
    background: "var(--pick)",
    color: "var(--ink)",
  },
});

const badLine = Decoration.line({ class: "bad" });
const badNumber = new (class extends GutterMarker {
  override elementClass = "bad";
})();

/** Lines with a problem, from 1. They move along while somebody types. */
const setBad = StateEffect.define<number[]>();
interface Marks {
  lines: DecorationSet;
  bad: number[];
}
const marks = StateField.define<Marks>({
  create: () => ({ lines: Decoration.none, bad: [] }),
  update(old, { effects, changes, state }) {
    for (const effect of effects) {
      if (!effect.is(setBad)) continue;
      const lines = new RangeSetBuilder<Decoration>();
      const bad = effect.value.filter((n) => n >= 1 && n <= state.doc.lines);
      for (const n of [...new Set(bad)].sort((a, b) => a - b)) {
        const { from } = state.doc.line(n);
        lines.add(from, from, badLine);
      }
      return { lines: lines.finish(), bad };
    }
    return changes.empty ? old : { ...old, lines: old.lines.map(changes) };
  },
  provide: (field) => [
    EditorView.decorations.from(field, (it) => it.lines),
    gutterLineClass.computeN([field], (state) => {
      const set = new RangeSetBuilder<GutterMarker>();
      const { lines } = state.field(field);
      for (const at = lines.iter(); at.value; at.next()) {
        set.add(at.from, at.from, badNumber);
      }
      return [set.finish()];
    }),
  ],
});

export default function ScriptView(props: {
  value: string;
  fields: string[];
  /** Of the model, such as `walk_time(lines)`, with what each is for. */
  functions: [string, string][];
  problems: Diagnostic[];
  /** Where to begin. */
  line?: number | undefined;
  change: (value: string) => void;
  ref?: Ref<ScriptHandle>;
}) {
  const { problems } = props;
  const place = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  /** The editor lives longer than one render. */
  const now = useRef(props);
  now.current = props;

  const goTo = (line: number) => {
    const it = view.current;
    if (!it) return;
    const { doc } = it.state;
    const { from } = doc.line(Math.min(Math.max(1, line), doc.lines));
    it.dispatch({ selection: { anchor: from }, scrollIntoView: true });
    it.focus();
  };
  useImperativeHandle(props.ref, () => ({
    goTo,
    insert: (word) => {
      const it = view.current;
      it?.dispatch(it.state.replaceSelection(word));
      it?.focus();
    },
  }));

  useEffect(() => {
    if (!place.current) return;
    const it = new EditorView({
      parent: place.current,
      state: EditorState.create({
        doc: now.current.value,
        extensions: [
          lineNumbers(),
          history(),
          bracketMatching(),
          highlightActiveLine(),
          StreamLanguage.define(lua),
          syntaxHighlighting(colors),
          indentUnit.of("  "),
          autocompletion({
            override: [(at) => complete(at, now.current)],
            icons: false,
          }),
          keymap.of([
            ...completionKeymap,
            ...defaultKeymap,
            ...historyKeymap,
            indentWithTab,
          ]),
          EditorView.contentAttributes.of({ "aria-label": text.logic.script }),
          EditorView.updateListener.of(({ docChanged, state }) => {
            if (docChanged) now.current.change(state.doc.toString());
          }),
          marks,
          look,
        ],
      }),
    });
    view.current = it;
    if (now.current.line) goTo(now.current.line);
    else it.focus();
    return () => it.destroy();
  }, []);

  useEffect(() => {
    const bad = problems.flatMap((p) =>
      p.severity === "error" && p.line ? [p.line] : [],
    );
    view.current?.dispatch({ effects: setBad.of(bad) });
  }, [problems]);

  return <div className="diagram script" ref={place} />;
}

const moments = ["on_create", "on_arrive", "on_start", "on_finish", "on_leave"];
const plainWords =
  "if then else elseif end local function and or not true false for in do while return";

function complete(
  at: CompletionContext,
  { fields, functions }: { fields: string[]; functions: [string, string][] },
) {
  const word = at.matchBefore(/[\w.]+/);
  if (!word && !at.explicit) return null;
  const known = [...functions, ...Object.entries(text.logic.help)];
  const helped = known.map(([label, detail]) => ({
    ...{ label, detail, type: "function" },
    // The cursor goes between the brackets.
    apply: label.replace(/\(.+\)$/, "("),
  }));
  const more = ["seconds(", "hours(", "math.max(", "math.ceil(", "math.round("];
  return {
    from: word?.from ?? at.pos,
    validFor: /^[\w.]*$/,
    options: [
      ...fields.map((label) => ({ label, type: "property" })),
      ...helped,
      ...more.map((label) => ({ label, type: "function" })),
      ...moments.map((label) => ({ label, type: "keyword" })),
      ...plainWords.split(" ").map((label) => ({ label, type: "keyword" })),
    ],
  };
}
