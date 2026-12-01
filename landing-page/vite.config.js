import { fileURLToPath } from 'node:url'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig, loadEnv } from 'vite'

// The site's pages. The policy pages are plain HTML (src/legal.css); Vercel
// serves them at /terms, /refunds and /privacy (cleanUrls in vercel.json).
const PAGES = ['index', 'terms', 'refunds', 'privacy']

// `npm run dev` also serves the API routes in api/ (Vercel runs them in
// production), with the server settings from .env.local (git-ignored).
function devApi() {
  return {
    name: 'dev-api',
    apply: 'serve',
    configureServer(server) {
      Object.assign(process.env, loadEnv('development', process.cwd(), ''))
      server.middlewares.use(async (req, res, next) => {
        const path = req.url.split('?')[0]
        if (!path.startsWith('/api/')) return next()
        let mod
        try {
          mod = await server.ssrLoadModule(`${path.replace(/\/$/, '')}.js`)
        } catch {
          return next()
        }
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
          method: req.method,
          headers: req.headers,
          body: chunks.length ? Buffer.concat(chunks) : undefined,
        })
        const response = await mod.default.fetch(request)
        res.statusCode = response.status
        response.headers.forEach((value, key) => res.setHeader(key, value))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
    },
  }
}

// `npm run dev`: /terms → terms.html and so on, like Vercel's cleanUrls.
function devCleanUrls() {
  return {
    name: 'dev-clean-urls',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query] = req.url.split('?')
        const page = path.replace(/^\/|\/$/g, '')
        if (page !== 'index' && PAGES.includes(page)) req.url = `/${page}.html${query ? `?${query}` : ''}`
        next()
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    devApi(),
    devCleanUrls(),
  ],
  build: {
    rollupOptions: {
      input: Object.fromEntries(PAGES.map((p) => [p, fileURLToPath(new URL(`${p}.html`, import.meta.url))])),
    },
  },
})
