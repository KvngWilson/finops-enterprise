"use client";
export function ReportChart({
  title,
  values,
}: {
  title: string;
  values: Record<string, number>;
}) {
  const max = Math.max(1, ...Object.values(values || {}));
  return (
    <section className="panel analytics-chart">
      <h2>{title}</h2>
      {Object.entries(values || {}).length === 0 ? (
        <p>No matching data.</p>
      ) : (
        <div className="analytics-bars" aria-label={title}>
          {Object.entries(values).map(([key, n]) => (
            <div key={key} title={`${key}: ${n}`}>
              <span>{key}</span>
              <div className="analytics-track">
                <div style={{ width: `${(100 * n) / max}%` }} />
              </div>
              <strong>{n}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
