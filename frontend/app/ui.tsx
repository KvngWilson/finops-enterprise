"use client";
import { useEffect, useRef, type ReactNode } from "react";
export function human(key: string) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/^./, (c) => c.toUpperCase());
}
export function Pager({
  page,
  pages,
  onChange,
}: {
  page: number;
  pages: number;
  onChange: (n: number) => void;
}) {
  const max = Math.max(1, pages);
  const start = Math.max(1, Math.min(page - 2, max - 4));
  return (
    <nav aria-label="Pagination" className="pagination ui-pagination">
      <button
        className="secondary"
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        Previous
      </button>
      {Array.from({ length: Math.min(5, max) }, (_, i) => start + i).map(
        (n) => (
          <button
            key={n}
            aria-current={n === page ? "page" : undefined}
            className={n === page ? "" : "secondary"}
            onClick={() => onChange(n)}
          >
            {n}
          </button>
        ),
      )}
      <span>
        Page {page} of {max}
      </span>
      <button
        className="secondary"
        disabled={page >= max}
        onClick={() => onChange(page + 1)}
      >
        Next
      </button>
    </nav>
  );
}
export function Fields({
  record,
  keys,
  render,
}: {
  record: Record<string, any>;
  keys: string[];
  render?: (record: Record<string, any>, key: string) => ReactNode;
}) {
  return (
    <dl className="ui-fields">
      {keys.map((k) => (
        <div key={k}>
          <dt>{human(k)}</dt>
          <dd>{render ? render(record, k) : String(record[k] ?? "—")}</dd>
        </div>
      ))}
    </dl>
  );
}
export function Tabs({
  items,
  value,
  onChange,
}: {
  items: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="ui-tabs" aria-label="Section views">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          aria-pressed={x.id === value}
          className={x.id === value ? "selected" : "secondary"}
          onClick={() => onChange(x.id)}
        >
          {x.label}
        </button>
      ))}
    </div>
  );
}
export function Status({ value }: { value: unknown }) {
  return (
    <span
      className={
        "badge " +
        String(value ?? "")
          .toLowerCase()
          .replace(/[^a-z]/g, "")
      }
    >
      {String(value ?? "—")}
    </span>
  );
}

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (typeof d.showModal === "function") d.showModal();
    if (!d.open) d.setAttribute("open", "");
    return () => {
      if (typeof d.close === "function" && d.open) d.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="panel ui-dialog"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
