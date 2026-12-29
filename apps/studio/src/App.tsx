import { floorItem } from "@jamlong/document";
import { useEffect, useRef } from "react";
import {
  definitionActions,
  itemActions,
  keysOf,
  menus,
  runActions,
} from "./actions";
import { BottomPanel } from "./BottomPanel";
import { ConnectWindow } from "./ConnectWindow";
import {
  chosen as allChosen,
  move,
  openDoc,
  paste,
  readClipboard,
} from "./commands";
import { DatabasePage, DatabaseTree } from "./Database";
import { DefinitionsList, DefinitionsTable } from "./Definitions";
import { DetailsPanel } from "./DetailsPanel";
import { placeDrawn, useToolHere } from "./drawing";
import { ExperimentWindow } from "./ExperimentWindow";
import { watchExperiment } from "./experiment";
import { FloorView } from "./FloorView";
import { loadAutosave, restoreAssets, startAutosave } from "./files";
import { watchFollowed } from "./follow";
import { LessonPanel } from "./LessonPanel";
import { LimitsWindow } from "./LimitsWindow";
import { LogicEditor } from "./LogicEditor";
import { Logo } from "./Logo";
import { openAddress } from "./lesson";
import { ContextMenu, MenuBar } from "./MenuBar";
import { watchPopups } from "./motion";
import { ObjectsPanel, OutlinePanel } from "./ObjectsPanel";
import { watchOutside } from "./outside";
import { PageTabs } from "./PageTabs";
import { connect } from "./run";
import { StatesWindow } from "./StatesWindow";
import { get, set, useStudio } from "./store";
import { text } from "./strings";
import { StatusBar, TimelineBar } from "./TimelineBar";
import { TimingWindow } from "./TimingWindow";

const arrowKeys: Record<string, [number, number]> = {
  ArrowLeft: [-0.5, 0],
  ArrowRight: [0.5, 0],
  ArrowUp: [0, -0.5],
  ArrowDown: [0, 0.5],
};

function onKeyDown(event: KeyboardEvent) {
  const { selected, popup, page } = get();
  const target = event.target as Element;
  const typing = target.matches(
    "input:not([type=range], [type=checkbox]), textarea, select",
  );
  const keys = keysOf(event);
  // It has its own keys, and Escape closes it by itself.
  const isEditor = ["logic", "function", "part"].includes(popup?.type ?? "");
  const isLarge = popup?.type === "experiment" || popup?.type === "states";
  if (isEditor || isLarge) {
    // Only undo and redo are for the model, outside of a field.
    if (isEditor || typing) return;
    if (!["Ctrl+Z", "Ctrl+Y"].includes(keys)) return;
  }
  if (event.key === "Escape") {
    if (typing) (target as HTMLElement).blur();
    set({ popup: null, linking: null, tool: null, notice: "" });
    return;
  }
  // In a field, only undo and redo are ours, so both always mean the model.
  if (typing && !["Ctrl+Z", "Ctrl+Y"].includes(keys)) return;
  const isWindow = ["about", "limits", "timing"].includes(popup?.type ?? "");
  if (isWindow || target.closest("[role=menu], [role=menubar]")) return;
  const step = arrowKeys[event.key];
  if (step && selected && page === "work" && !target.matches("[type=range]")) {
    event.preventDefault();
    const [x, y] = step;
    const { floor } = get().doc.layout;
    if (floor && floorItem(get().doc, selected)) {
      return placeDrawn(selected, floor, { x, y });
    }
    return move(allChosen(), x, y, `arrows.${selected}`);
  }
  if (event.key === "Enter" && get().tool && !target.closest("button, a")) {
    return useToolHere();
  }
  if (keys === "Space") {
    if (target.closest("button, input")) return;
    event.preventDefault();
    const { run } = runActions();
    if (!run.disabled) run.run();
    return;
  }
  const chosen = page === "work" ? itemActions(selected) : definitionActions();
  const all = [...chosen, ...Object.values(menus()).flat()];
  // What draws on the floor or looks at it has no key while it is out of sight.
  const action = all.find(
    (it) => it.keys === keys && (page === "work" || !it.floor),
  );
  // The browser reports a paste by itself, with what is on the clipboard.
  if (!action || keys === "Ctrl+V") return;
  event.preventDefault();
  if (!action.disabled) action.run();
}

function onPaste(event: ClipboardEvent) {
  const target = event.target as Element;
  if (target.closest("input, textarea, dialog")) return;
  if (get().page !== "work") return;
  readClipboard(event.clipboardData?.getData("text") ?? "");
  paste();
}

export function App() {
  const { dark } = useStudio((s) => s.preferences);
  const name = useStudio((s) => s.doc.model.name);
  const page = useStudio((s) => s.page);
  useEffect(() => {
    const saved = loadAutosave();
    if (saved) {
      openDoc(saved);
      void restoreAssets();
    }
    const stops = [
      connect(),
      startAutosave(),
      watchExperiment(),
      watchFollowed(),
      watchOutside(),
    ];
    openAddress();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("paste", onPaste);
      for (const stop of stops) stop();
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);

  const app = useRef<HTMLDivElement>(null);
  useEffect(() => (app.current ? watchPopups(app.current) : undefined), []);

  return (
    <div className="app" ref={app}>
      <header className="header">
        <Logo height={22} />
        <PageTabs />
        <span className="mute cut">{name}</span>
      </header>
      <MenuBar />
      <div className="workspace">
        {page === "work" && <ObjectsPanel />}
        {page === "work" && <OutlinePanel />}
        {page === "defs" && <DefinitionsList />}
        {page === "data" && <DatabaseTree />}
        <LessonPanel />
        {page === "defs" && <DefinitionsTable />}
        {page === "data" && <DatabasePage />}
        {/* The floor stays, so that it is as it was left. */}
        <div className="centre" hidden={page !== "work"}>
          <FloorView />
          <BottomPanel />
        </div>
        <DetailsPanel />
      </div>
      <TimelineBar />
      <StatusBar />
      <ContextMenu />
      <AboutWindow />
      <LimitsWindow />
      <ConnectWindow />
      <TimingWindow />
      <LogicEditor />
      <StatesWindow />
      <ExperimentWindow />
    </div>
  );
}

function AboutWindow() {
  const open = useStudio((s) => s.popup?.type === "about");
  const engineHash = useStudio((s) => s.engineHash);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (!open) return null;
  const t = text.about;
  const close = () => set({ popup: null });
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a dialog by itself.
    <dialog
      ref={dialog}
      className="popup"
      aria-label={text.commands.about}
      onClose={close}
      onClick={(event) => event.target === dialog.current && close()}
    >
      <div className="about">
        <Logo height={44} />
        <p>{t.origin}</p>
        <p>{t.licence}</p>
        <p className="mute">{t.engine(engineHash)}</p>
        <p>
          <a href="https://jamlong.app">jamlong.app</a>,{" "}
          <a href="https://github.com/jamlong-app/jamlong">{t.source}</a>,{" "}
          <a href="./licences.txt" target="_blank" rel="noreferrer">
            {t.libraries}
          </a>
        </p>
        <button type="button" className="button main" onClick={close}>
          {t.close}
        </button>
      </div>
    </dialog>
  );
}
