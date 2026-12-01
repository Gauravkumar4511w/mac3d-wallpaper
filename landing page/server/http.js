// Small helpers shared by the API routes (landing page/api/*). Each route is a
// Vercel Function with a Web-standard handler: `export default { fetch }`.

export class HttpError extends Error {
  constructor(status, code, message = code) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

/** The Firebase ID token from `Authorization: Bearer …`, if any. */
export function bearerToken(request) {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') || '')
  return match ? match[1] : null
}

/** The JSON body, or {} when there is none. Throws 400 on malformed JSON. */
export async function readJson(request) {
  const text = await request.text()
  if (!text.trim()) return {}
  try {
    const body = JSON.parse(text)
    return body && typeof body === 'object' ? body : {}
  } catch {
    throw new HttpError(400, 'bad_json', 'The request body isn’t valid JSON.')
  }
}

/** A route: one handler per HTTP method; errors become JSON responses. */
export function route(handlers) {
  return {
    async fetch(request) {
      const handler = handlers[request.method]
      if (!handler) {
        return new Response(null, { status: 405, headers: { allow: Object.keys(handlers).join(', ') } })
      }
      try {
        return await handler(request)
      } catch (error) {
        if (error instanceof HttpError) return json(error.status, { error: error.code, message: error.message })
        console.error(`[api] ${request.method} ${new URL(request.url).pathname}:`, error)
        return json(500, { error: 'server_error', message: 'Something went wrong on our side. Try again in a moment.' })
      }
    },
  }
}
