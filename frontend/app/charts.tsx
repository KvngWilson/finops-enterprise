"use client";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
export function ReportChart({
  title,
  values,
}: {
  title: string;
  values: Record<string, number>;
}) {
  const data = Object.entries(values || {}).map(([label, count]) => ({
    label,
    count,
  }));
  return (
    <section className="panel analytics-chart">
      <h2>{title}</h2>
      {Object.entries(values || {}).length === 0 ? (
        <p>No matching data.</p>
      ) : (
        <div style={{ minWidth: 0, width: "100%" }}>
          <ResponsiveContainer
            width="100%"
            height={220}
            initialDimension={{ width: 320, height: 220 }}
          >
            <BarChart
              data={data}
              margin={{ left: 0, right: 14, top: 8, bottom: 10 }}
            >
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} minTickGap={16} />
              <YAxis allowDecimals={false} width={44} />
              <Tooltip />
              <Bar
                dataKey="count"
                name="Count"
                fill="#ad842f"
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
          <details>
            <summary>View chart values</summary>
            <table aria-label={title}>
              <thead>
                <tr>
                  <th>Category</th>
                  <th>Count</th>
                </tr>
              </thead>
              <tbody>
                {data.map(({ label, count }) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>{count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </div>
      )}
    </section>
  );
}
