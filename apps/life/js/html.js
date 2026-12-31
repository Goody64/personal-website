// Helpers for text placed into HTML strings. Anything a person typed, or that came
// from a file, a bank or the database, must go through one of these.
(() => {
  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  /** For text between tags and inside quoted attributes. */
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

  /** A complete, quoted string argument for an inline handler: onclick="open(${jsArg(name)})" */
  const jsArg = (value) => esc(JSON.stringify(String(value ?? '')));

  /** For href. Only web links are allowed; anything else becomes "#". */
  const safeUrl = (value) => (/^https?:\/\//i.test(String(value ?? '').trim()) ? esc(String(value).trim()) : '#');

  Object.assign(window, { esc, jsArg, safeUrl });
})();
