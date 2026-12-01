// Dodo Payments' authenticated API (https://docs.dodopayments.com/api-reference).
// The secret API key never leaves the server.

export class DodoError extends Error {
  constructor(status, code, message) {
    super(message || `Dodo Payments answered ${status}`)
    this.status = status
    this.code = code
  }
}

export function dodoClient({ apiKey, base, fetch = globalThis.fetch }) {
  async function call(method, path, body) {
    const response = await fetch(base + path, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    let data = {}
    try {
      data = text ? JSON.parse(text) : {}
    } catch {
      // not JSON: keep {}
    }
    if (!response.ok) throw new DodoError(response.status, data.code, data.message)
    return data
  }

  return {
    /** POST /checkouts → { session_id, checkout_url, … } */
    createCheckout: (session) => call('POST', '/checkouts', session),
    /** PATCH /license_keys/{id} — turns a key off (used when a dispute is lost). */
    disableLicenseKey: (id) => call('PATCH', `/license_keys/${encodeURIComponent(id)}`, { disabled: true }),
  }
}
