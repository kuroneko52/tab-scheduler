function legacyDomainException(value) {
  const url = parseHttpUrl(value);
  if (!url) return null;
  return { type: "domain", value: url.hostname.toLowerCase() };
}
