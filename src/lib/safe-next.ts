// Where to land after signing in, when the login was started from a shared
// link. Treated as hostile: an unchecked value here would let someone hand
// out a login link on our domain that lands on theirs. Only a plain same-site
// path is accepted — no scheme, no host, and no leading double slash, which
// browsers read as protocol-relative.
//
// Used by the Google callback and by the login-code form on /login.
export function safeNext(raw: string | null): string | null {
  if (!raw) return null
  if (!raw.startsWith('/') || raw.startsWith('//')) return null
  if (!/^\/[A-Za-z0-9/_\-?=&%.]*$/.test(raw)) return null
  return raw
}
