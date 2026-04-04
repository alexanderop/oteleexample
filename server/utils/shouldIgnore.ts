const IGNORED_PREFIXES = ['/_nuxt', '/_fonts', '/__nuxt_vite_node__']
const IGNORED_EXACT = ['/api/__otel', '/favicon.ico']

export function shouldIgnore(path: string): boolean {
  return IGNORED_PREFIXES.some(p => path.startsWith(p))
    || IGNORED_EXACT.includes(path)
}
