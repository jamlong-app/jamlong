import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  type Action,
  floorActions,
  itemActions,
  type MenuName,
  menus,
  popupTitle,
  showKeys,
} from "./actions";
import { PageTabs } from "./PageTabs";
import { redo, set, undo, useStudio } from "./store";
import { text } from "./strings";

/** Moves between the items of a menu with the arrow keys. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const items = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      "[role=menuitem]:not(:disabled)",
    ),
  ];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[(at + step + items.length) % items.length]?.focus();
}

export function Menu({ items, close }: { items: Action[]; close: () => void }) {
  return items.map((item) => (
    <button
      key={item.label}
      type="button"
      role="menuitem"
      className={`button ${item.gap ? "gap" : ""} ${item.danger ? "danger" : ""}`}
      disabled={item.disabled ?? false}
      onClick={() => {
        close();
        item.run();
      }}
    >
      <span className="tick">{item.ticked ? "✓" : ""}</span>
      <span className="grow">{item.label}</span>
      {item.keys && <span className="key">{showKeys(item.keys)}</span>}
    </button>
  ));
}

export function MenuBar() {
  // Everything here can change what a menu offers.
  const state = useStudio();
  const [open, setOpen] = useState<MenuName | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const lists = menus();
  const names = Object.keys(lists) as MenuName[];
  const close = () => setOpen(null);

  useEffect(() => {
    if (open)
      bar.current
        ?.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")
        ?.focus();
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (!open) return;
    moveFocus(event);
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step) {
      const next = (names.indexOf(open) + step + names.length) % names.length;
      setOpen(names[next] ?? null);
    }
    if (event.key === "Escape") {
      close();
      bar.current?.querySelector<HTMLElement>(`[data-menu=${open}]`)?.focus();
    }
    event.stopPropagation();
  };

  return (
    <div className="menu-row">
      {open && (
        <div className="backdrop" role="presentation" onPointerDown={close} />
      )}
      <div
        className="menubar"
        role="menubar"
        tabIndex={-1}
        ref={bar}
        onKeyDown={onKeyDown}
      >
        {names.map((name) => (
          <div key={name}>
            <button
              type="button"
              className="button"
              data-menu={name}
              aria-haspopup="menu"
              aria-expanded={open === name}
              onClick={() => setOpen(open === name ? null : name)}
              onPointerEnter={() => open && setOpen(name)}
            >
              {text.menus[name]}
            </button>
            {open === name && (
              <div
                className="popup menu"
                role="menu"
                aria-label={text.menus[name]}
              >
                <Menu items={lists[name]} close={close} />
              </div>
            )}
          </div>
        ))}
        <hr />
        <UndoButton
          label={text.commands.undo}
          run={undo}
          disabled={state.past.length === 0}
        />
        <UndoButton
          label={text.commands.redo}
          run={redo}
          disabled={state.future.length === 0}
          flip
        />
      </div>
      <hr />
      <PageTabs />
    </div>
  );
}

function UndoButton(props: {
  label: string;
  run: () => void;
  disabled: boolean;
  flip?: boolean;
}) {
  return (
    <button
      type="button"
      className="button"
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      onClick={props.run}
    >
      <svg
        aria-hidden="true"
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        transform={props.flip ? "scale(-1 1)" : undefined}
      >
        <path d="M4 3v4h4M4.4 7A5 5 0 1 1 4 11" />
      </svg>
    </button>
  );
}

export function ContextMenu() {
  const { popup } = useStudio();
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (popup?.type !== "context" || !menu.current) return;
    const { offsetWidth, offsetHeight } = menu.current;
    const { x, y } = popup.screen;
    const left = Math.max(4, Math.min(x, innerWidth - offsetWidth - 6));
    const top = Math.max(4, Math.min(y, innerHeight - offsetHeight - 6));
    // It grows from the pointer, also where it has to open to the other side.
    const transformOrigin = `${x - left}px ${y - top}px`;
    setPlace({ left, top, transformOrigin });
    menu.current.focus();
  }, [popup]);

  if (popup?.type !== "context") return null;
  const items = popup.id
    ? itemActions(popup.id, popup.floor)
    : floorActions(popup.floor);
  const close = () => set({ popup: null });
  return (
    <>
      <div
        className="backdrop"
        role="presentation"
        onPointerDown={close}
        onContextMenu={(event) => event.preventDefault()}
      />
      <div
        className="popup menu context"
        role="menu"
        aria-label={popupTitle(popup.id)}
        tabIndex={-1}
        ref={menu}
        style={place}
        onKeyDown={moveFocus}
        onContextMenu={(event) => event.preventDefault()}
      >
        <h3 className="cut">{popupTitle(popup.id)}</h3>
        <Menu items={items} close={close} />
      </div>
    </>
  );
}
