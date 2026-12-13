// Only copy public fields present in the caller's projection. Request and
// response metadata are sanitized by the integration service before storage.
const fields = [
  "integrationId", "operation", "transactionId", "externalReference",
  "endpoint", "method", "status", "httpStatus", "responseTime",
  "requestData", "responseData", "errorMessage", "createdAt",
];

export function serializeIntegrationLog(row) {
  const result = {};
  for (const field of fields) {
    if (Object.hasOwn(row, field)) result[field] = row[field];
  }
  const id = row.transactionId;
  result.transactionId = typeof id === "string" ? id : null;
  return result;
}
