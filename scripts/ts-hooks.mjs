/**
 * Loader hooks for `scripts/examples.ts`, so `node` can run the app's own modules: it strips types
 * but rejects parameter properties, and it does not resolve the extensionless relative imports the
 * app uses. Each `.ts` file is transpiled with the TypeScript in devDependencies, and a relative
 * import without an extension resolves to the `.ts` file or its `index.ts`.
 *
 * Registered by the `examples` script with `node --import ./scripts/ts-hooks.mjs`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

const EXTENSION = /\.[a-z]+$/i

function resolveRelative(specifier, parentURL) {
  if (!parentURL?.startsWith('file:') || !(specifier.startsWith('.') || specifier.startsWith('/')) || EXTENSION.test(specifier)) {
    return undefined
  }
  const path = fileURLToPath(new URL(specifier, parentURL))
  const candidate = [`${path}.ts`, `${path}/index.ts`].find(file => existsSync(file))
  return candidate ? pathToFileURL(candidate).href : undefined
}

registerHooks({
  resolve(specifier, context, next) {
    return next(resolveRelative(specifier, context.parentURL) ?? specifier, context)
  },
  load(url, context, next) {
    if (!url.startsWith('file:') || !url.endsWith('.ts')) {
      return next(url, context)
    }
    const file = fileURLToPath(url)
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2023,
        inlineSourceMap: true,
      },
    })
    return { format: 'module', source: outputText, shortCircuit: true }
  },
})
