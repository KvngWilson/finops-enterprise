import test from "node:test";
import assert from "node:assert/strict";
import { page, dateFilter } from "../src/services/risk-query-utils.js";
test("read-side pagination retains totals and bounds", () => {
  assert.deepEqual(page([1, 2, 3], { page: 2, pageSize: 2 }), {
    data: [3],
    pagination: { page: 2, pageSize: 2, total: 3, totalPages: 2 },
  });
  assert.equal(page([], { page: -4, pageSize: 200 }).pagination.pageSize, 100);
});
test("read-side date filters reject invalid dates and preserve UTC endpoints", () => {
  assert.equal(dateFilter("2026-01-01", "from"), "2026-01-01T00:00:00.000Z");
  assert.equal(
    dateFilter("2026-01-01", "to", true),
    "2026-01-01T23:59:59.999Z",
  );
  assert.throws(() => dateFilter("2026-02-30", "from"));
});
