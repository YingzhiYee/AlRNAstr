import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { label as readable } from "./text";

export type Option = { value: string; label: string; disabled?: boolean };

/** "All ..." first, then one choice per key, as the filters list them. */
export const choices = (all: string, keys: object | undefined, name: (v: string) => string = readable): Option[] => [
  { value: "", label: all },
  ...Object.keys(keys ?? {}).map((value) => ({ value, label: name(value) })),
];

/**
 * A drop-down in the site's own style, following the WAI-ARIA select-only combobox: focus stays on the
 * button, arrows, Home, End, Page keys and typing move through the list, Enter or Space picks, Escape
 * leaves the value alone. The list is a popover, so no card or table can clip it.
 */
export function Select({
  value,
  options,
  onChange,
  label,
  name,
  className,
}: {
  value: string;
  options: Option[];
  onChange: (value: string) => void;
  /** visible caption above the box */
  label?: ReactNode;
  /** spoken name where there is no visible caption */
  name?: string;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", timer: 0 });
  const selected = Math.max(0, options.findIndex((o) => o.value === value));

  useLayoutEffect(() => {
    if (!open) return;
    const menu = list.current!;
    menu.showPopover?.();
    const place = () => {
      const box = button.current!.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const height = window.innerHeight;
      menu.style.minWidth = box.width + "px";
      menu.style.maxWidth = Math.max(box.width, Math.min(440, width - 16)) + "px";
      const below = height - box.bottom - 14;
      const above = box.top - 14;
      const up = below < Math.min(menu.scrollHeight, 260) && above > below;
      menu.style.maxHeight = Math.max(132, Math.min(340, up ? above : below)) + "px";
      menu.style.left = Math.max(8, Math.min(box.left, width - menu.offsetWidth - 8)) + "px";
      menu.style.top = up ? "auto" : box.bottom + 6 + "px";
      menu.style.bottom = up ? height - box.top + 6 + "px" : "auto";
      menu.classList.toggle("is-up", up);
    };
    place();
    const outside = (e: Event) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      if (menu.hidePopover && menu.matches(":popover-open")) menu.hidePopover();
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [open, options.length]);

  useEffect(() => {
    if (open) list.current?.querySelector(`[data-at="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, at]);

  /** The next enabled option from `from`, walking by `step`; stays put at either end. */
  function reach(from: number, step: number) {
    for (let i = from; i >= 0 && i < options.length; i += step) if (!options[i].disabled) return i;
    return at;
  }
  const show = (index = selected) => {
    setAt(index);
    setOpen(true);
  };
  function pick(index: number) {
    const option = options[index];
    if (option?.disabled) return;
    setOpen(false);
    if (option && option.value !== value) onChange(option.value);
  }
  function typeAhead(key: string) {
    const state = typed.current;
    window.clearTimeout(state.timer);
    state.text += key.toLowerCase();
    state.timer = window.setTimeout(() => (state.text = ""), 600);
    // one letter pressed again moves to the next match; a longer word keeps narrowing
    const repeat = [...state.text].every((c) => c === state.text[0]);
    const wanted = repeat ? state.text[0] : state.text;
    const start = (open ? at : selected) + (repeat ? 1 : 0);
    for (let n = 0; n < options.length; n++) {
      const i = (start + n) % options.length;
      if (!options[i].disabled && options[i].label.toLowerCase().startsWith(wanted)) return show(i);
    }
    if (!open) show();
  }
  function keys(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey) return;
    const printable = e.key.length === 1 && (e.key !== " " || !!typed.current.text);
    if (printable && !e.altKey) {
      e.preventDefault();
      return typeAhead(e.key);
    }
    const first = () => reach(0, 1);
    const last = () => reach(options.length - 1, -1);
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) show();
      else if (e.key === "Home") show(first());
      else if (e.key === "End") show(last());
      else return;
    } else if (e.key === "ArrowUp" && e.altKey) pick(at);
    else if (e.key === "ArrowDown") setAt(reach(at + 1, 1));
    else if (e.key === "ArrowUp") setAt(reach(at - 1, -1));
    else if (e.key === "Home") setAt(first());
    else if (e.key === "End") setAt(last());
    else if (e.key === "PageDown") setAt(reach(Math.min(options.length - 1, at + 10), -1));
    else if (e.key === "PageUp") setAt(reach(Math.max(0, at - 10), 1));
    else if (e.key === "Enter" || e.key === " ") pick(at);
    else if (e.key === "Escape") {
      // only the list closes; nothing behind it should also react
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === "Tab") return pick(at);
    else return;
    e.preventDefault();
  }

  return (
    <div className={"field" + (className ? " " + className : "")} ref={root}>
      {label && (
        <span className="field-label" id={id + "label"} onClick={() => button.current?.focus()}>
          {label}
        </span>
      )}
      <button
        ref={button}
        type="button"
        className="dropdown"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id + "list"}
        aria-labelledby={label ? id + "label" : undefined}
        aria-label={label ? undefined : name}
        aria-activedescendant={open ? id + at : undefined}
        onClick={() => {
          button.current?.focus();
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={keys}
        onKeyUp={(e) => e.key === " " && e.preventDefault()}
        onBlur={() => setOpen(false)}
      >
        <span>{options[selected]?.label}</span>
      </button>
      <ul
        ref={list}
        id={id + "list"}
        role="listbox"
        className="dropdown-list"
        popover="manual"
        hidden={!open}
        aria-labelledby={label ? id + "label" : undefined}
        aria-label={label ? undefined : name}
        // keep focus on the button while the pointer is on the list
        onMouseDown={(e) => e.preventDefault()}
      >
        {open &&
          options.map((o, i) => (
            <li
              key={o.value}
              id={id + i}
              data-at={i}
              role="option"
              aria-selected={i === selected}
              aria-disabled={o.disabled || undefined}
              className={i === at ? "is-active" : undefined}
              onPointerMove={() => !o.disabled && i !== at && setAt(i)}
              onClick={() => pick(i)}
            >
              {o.label}
            </li>
          ))}
      </ul>
    </div>
  );
}
