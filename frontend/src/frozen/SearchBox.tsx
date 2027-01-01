import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { fetchRecords, type Summary } from "./api";

/**
 * The keyword field with matching records listed underneath. Enter without a highlighted
 * record submits the form as before. The list hangs below the nearest positioned ancestor,
 * so it never covers the submit button.
 */
export function SearchBox({
  value,
  change,
  open,
  id,
  placeholder,
}: {
  value: string;
  change: (v: string) => void;
  open: (id: string) => void;
  id?: string;
  placeholder: string;
}) {
  const [found, setFound] = useState<{ items: Summary[]; total: number }>({ items: [], total: 0 });
  const [shown, setShown] = useState(false);
  const [at, setAt] = useState(-1);
  const list = useId();
  const q = value.trim();

  useEffect(() => {
    setAt(-1);
    if (!shown || q.length < 2) {
      setFound({ items: [], total: 0 });
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetchRecords({ q, limit: 5 })
        .then((page) => !cancelled && setFound({ items: page.items, total: page.total }))
        .catch(() => !cancelled && setFound({ items: [], total: 0 }));
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q, shown]);

  const visible = shown && q.length >= 2 && found.items.length > 0;
  function key(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") setShown(false);
    if (!visible) return;
    const n = found.items.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((i) => (e.key === "ArrowDown" ? (i + 1) % n : (i <= 0 ? n : i) - 1));
    } else if (e.key === "Enter") {
      if (at >= 0) {
        e.preventDefault();
        open(found.items[at].record_id);
      }
      setShown(false);
    }
  }

  return (
    <>
      <input
        id={id}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={visible && at >= 0 ? list + at : undefined}
        onChange={(e) => {
          setShown(true);
          change(e.target.value);
        }}
        onClick={() => setShown(true)}
        onBlur={() => setShown(false)}
        onKeyDown={key}
      />
      {visible && (
        // keep focus in the field while the pointer is on the list
        <ul className="suggest" id={list} role="listbox" onMouseDown={(e) => e.preventDefault()}>
          {found.items.map((r, i) => (
            <li
              key={r.record_id}
              id={list + i}
              role="option"
              aria-selected={i === at}
              onMouseEnter={() => setAt(i)}
              onClick={(e) => {
                e.preventDefault();
                setShown(false);
                open(r.record_id);
              }}
            >
              <span className="mono">{r.record_id}</span>
              <strong>{r.name}</strong>
              {r.organism && <small>{r.organism}</small>}
            </li>
          ))}
          {found.total > found.items.length && (
            <li className="suggest-more" role="presentation">
              {found.total} matches · press Enter to see all
            </li>
          )}
        </ul>
      )}
    </>
  );
}
