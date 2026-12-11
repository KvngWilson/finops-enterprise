import { fail } from "../domain/errors.js";
export function safePage(q = {}) {
  const page = Math.max(1, Math.min(100000, Number.parseInt(q.page, 10) || 1));
  const pageSize = Math.max(
    1,
    Math.min(100, Number.parseInt(q.pageSize, 10) || 20),
  );
  return { page, pageSize };
}
export function page(items, q) {
  const { page, pageSize } = safePage(q);
  return {
    data: items.slice((page - 1) * pageSize, page * pageSize),
    pagination: {
      page,
      pageSize,
      total: items.length,
      totalPages: Math.ceil(items.length / pageSize),
    },
  };
}
export function dateFilter(value, field, end = false) {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    fail(400, "INVALID_DATE", `${field} must use YYYY-MM-DD.`);
  const d = new Date(`${value}T${end ? "23:59:59.999" : "00:00:00.000"}Z`);
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value)
    fail(400, "INVALID_DATE", `${field} must be a valid calendar date.`);
  return d.toISOString();
}

// Page and count in one database operation; only the requested records cross the wire.
export async function aggregatePage(collection, pipeline, sort, q = {}) {
  const { page, pageSize } = safePage(q);
  const [result] = await collection.aggregate([
    ...pipeline,
    { $facet: {
      data: [{ $sort: sort }, { $skip: (page - 1) * pageSize }, { $limit: pageSize }],
      count: [{ $count: "total" }],
    } },
  ]).toArray();
  const total = result?.count[0]?.total ?? 0;
  return { data: result?.data ?? [], pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) } };
}
