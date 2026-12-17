/**
 * Returns a bare UUID cloud identifier unchanged or extracts the identifier
 * from a legacy Jira site ARI. Returns `undefined` for other inputs.
 *
 * Example: `ari:cloud:jira::site/abc-123` → `abc-123`
 */
export function extractCloudId(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    return value;
  }
  const match = /^ari:cloud:jira::site\/([a-z0-9_-]+)$/i.exec(value);
  return match?.[1];
}
