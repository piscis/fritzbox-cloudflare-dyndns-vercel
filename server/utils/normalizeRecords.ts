export function normalizeZone(zone: string): string {
  return zone.trim().toLowerCase().replace(/\.+$/, '')
}

export function normalizeRecordToFqdn(rawLabel: string, zone: string): string {
  const normalizedZone = normalizeZone(zone)
  const label = rawLabel.trim().toLowerCase().replace(/\.+$/, '')
  if (label === '' || label === '@' || label === normalizedZone) {
    return normalizedZone
  }
  if (label.endsWith(`.${normalizedZone}`)) {
    return label
  }
  return `${label}.${normalizedZone}`
}

export function parseRecordList(raw: string | string[], zone: string): string[] {
  const values = Array.isArray(raw)
    ? raw
    : [raw]
  const seen = new Set<string>()
  const result: string[] = []

  for (const value of values) {
    for (const part of value.split(',')) {
      const trimmed = part.trim()
      if (!trimmed) {
        continue
      }
      const fqdn = normalizeRecordToFqdn(trimmed, zone)
      if (!seen.has(fqdn)) {
        seen.add(fqdn)
        result.push(fqdn)
      }
    }
  }

  return result
}
