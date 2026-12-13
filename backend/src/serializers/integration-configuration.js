export function serializeConfiguration(row) {
  const { serviceName, baseUrl, timeout, authenticationType, enabled,
    createdAt, updatedAt, updatedBy } = row;
  return { serviceName, baseUrl, timeout, authenticationType, enabled, createdAt, updatedAt,
    updatedBy: typeof updatedBy === "string" ? updatedBy : null };
}
