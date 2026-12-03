import { isPackageName } from '../account/validation'

/** The package ecosystems a scan reads, by their package URL type. */
export const ECOSYSTEMS = ['npm', 'pypi', 'cargo', 'gem', 'golang', 'composer'] as const

export type Ecosystem = typeof ECOSYSTEMS[number]

const PYPI_NAME = /^[a-z\d](?:[\w.-]*[a-z\d])?$/i
const CARGO_NAME = /^[a-z\d][\w-]{0,63}$/i
const GEM_NAME = /^[\w.-]{1,100}$/
const GO_MODULE = /^[a-z\d-]+(?:\.[a-z\d-]+)+(?:\/[\w.~+-]+)*$/i
/** Each separator must be followed by a letter or digit, so a name has one way to match. */
const COMPOSER_NAME = /^[a-z\d]+(?:[_.-][a-z\d]+)*\/[a-z\d]+(?:(?:[_.]|-{1,2})[a-z\d]+)*$/
const MAX_GO_MODULE_LENGTH = 300

export function isEcosystem(value: unknown): value is Ecosystem {
  return typeof value === 'string' && (ECOSYSTEMS as readonly string[]).includes(value)
}

/** Whether `name` is a valid package name in `ecosystem`, in its normalised form. */
export function isEcosystemPackageName(ecosystem: Ecosystem, name: unknown): name is string {
  if (typeof name !== 'string') {
    return false
  }
  switch (ecosystem) {
    case 'npm':
      return isPackageName(name)
    case 'pypi':
      return name.length <= 214 && PYPI_NAME.test(name) && name === normalisePackageName(ecosystem, name)
    case 'cargo':
      return CARGO_NAME.test(name)
    case 'gem':
      return GEM_NAME.test(name) && name !== '.' && name !== '..'
    case 'golang':
      return name.length <= MAX_GO_MODULE_LENGTH && GO_MODULE.test(name) && !name.split('/').some(segment => segment === '.' || segment === '..')
    case 'composer':
      return name.length <= 214 && COMPOSER_NAME.test(name)
  }
}

/**
 * The form a registry treats as the same package: PyPI names are lowercased with runs of `-`, `_`
 * and `.` as one `-`, and Composer names are lowercased.
 */
export function normalisePackageName(ecosystem: Ecosystem, name: string): string {
  if (ecosystem === 'pypi') {
    return name.toLowerCase().replace(/[-_.]+/g, '-')
  }
  if (ecosystem === 'composer') {
    return name.toLowerCase()
  }
  return name
}
