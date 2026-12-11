"use client";
import type { ReactNode } from "react";

type Metric = {
  label: string;
  value: ReactNode;
  tone?: "blue" | "green" | "amber" | "red";
};

export function MetricStrip({items, label}: {items: Metric[]; label: string}) {
  return (
    <section className="ux-metrics" aria-label={label}>
      {items.map(item => (
        <article key={item.label} className={`ux-metric ux-metric-${item.tone || "blue"}`}>
          <span>{item.label}</span>
          <strong>{item.value ?? "—"}</strong>
        </article>
      ))}
    </section>
  );
}

export function Steps({labels, current}: {labels: string[]; current: number}) {
  return (
    <ol className="ux-steps" aria-label="Workflow progress">
      {labels.map((label, i) => (
        <li key={label} aria-current={i === current ? "step" : undefined}
          className={i < current ? "done" : i === current ? "current" : ""}>
          <span aria-hidden="true">{i < current ? "✓" : i + 1}</span>
          {label}
        </li>
      ))}
    </ol>
  );
}

export function WorkspaceSummary({title, children}: {title: string; children: ReactNode}) {
  return (
    <section className="ux-summary" aria-label={title}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
