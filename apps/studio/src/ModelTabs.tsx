import { type KeyboardEvent, useEffect, useRef } from "react";
import {
  closeModel,
  isChanged,
  namesOfModels,
  openNew,
  showModel,
  turnModel,
} from "./models";
import { get, useStudio } from "./store";
import { text } from "./strings";

const t = text.models;

const Icon = ({ size, d }: { size: number; d: string }) => (
  <svg
    aria-hidden="true"
    width={size}
    height={size}
    viewBox={`0 0 ${size} ${size}`}
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
  >
    <path d={d} />
  </svg>
);

/** The open models, at the top of the window. */
export function ModelTabs() {
  const models = useStudio((s) => s.models);
  const root = useStudio((s) => s.root);
  const opened = useStudio((s) => s.opened);
  const list = useRef<HTMLDivElement>(null);
  const names = namesOfModels({ models, root });
  const front = () =>
    list.current?.querySelector<HTMLElement>("[aria-selected=true]");
  useEffect(() => {
    front()?.parentElement?.scrollIntoView({
      ...{ block: "nearest", inline: "nearest" },
    });
  }, [opened, models.length]);

  const onKeyDown = (event: KeyboardEvent, id: number) => {
    const step = ({ ArrowRight: 1, ArrowLeft: -1 } as const)[event.key];
    if (!step && event.key !== "Delete") return;
    // Outside, these keys are about what is selected on the floor.
    event.preventDefault();
    event.stopPropagation();
    if (step) turnModel(step);
    else closeModel(id);
    // The question about unsaved changes has the focus while it is open.
    if (!get().popup) requestAnimationFrame(() => front()?.focus());
  };

  return (
    <div className="model-tabs">
      <div className="models" role="tablist" aria-label={t.label} ref={list}>
        {models.map((model, i) => {
          const { id, inFile } = model;
          const { name = "", number = "" } = names[i] ?? {};
          const full = name + number;
          const isDirty = isChanged({ models, root }, model);
          const isFront = id === opened;
          const title = isDirty
            ? t.isChanged(full)
            : inFile
              ? t.isSaved(full)
              : full;
          return (
            <div
              key={id}
              className={isFront ? "model front" : "model"}
              role="presentation"
              title={title}
              // The middle button would scroll otherwise.
              onMouseDown={(event) =>
                event.button === 1 && event.preventDefault()
              }
              onAuxClick={(event) => event.button === 1 && closeModel(id)}
            >
              <button
                type="button"
                role="tab"
                aria-selected={isFront}
                aria-label={title}
                tabIndex={isFront ? 0 : -1}
                onClick={() => showModel(id)}
                onKeyDown={(event) => onKeyDown(event, id)}
              >
                <span className="cut">{name}</span>
                {number && <span className="number">{number}</span>}
                {isDirty && <span className="dirty" />}
              </button>
              <button
                type="button"
                aria-label={t.close(full)}
                title={text.commands.close}
                onClick={() => closeModel(id)}
              >
                <Icon size={10} d="M1.500 1.500l7 7M8.500 1.500l-7 7" />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="button"
        aria-label={text.commands.newModel}
        title={text.commands.newModel}
        onClick={openNew}
      >
        <Icon size={12} d="M6 1.500v9M1.500 6h9" />
      </button>
    </div>
  );
}
