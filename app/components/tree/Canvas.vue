<script setup lang="ts">
import type { Gift, GiftParty, TreeSnapshot, TreeStats } from '#shared/types/gift'
import { snapshotChanges } from '#shared/utils/art/snapshot'
import type { TreeSelectSource } from '~/composables/useTreeView'

const { snapshot, star, expected, opening, keepClear = [], keepClearThinned = [], keepOut = [], overlays } = defineProps<{
  snapshot: TreeSnapshot | null
  /** The recipient the star shines for today, named while the star is hovered and opened when it is clicked. */
  star?: GiftParty | null
  /** A gift the first frame shows centred, zoomed in and selected, when it is on the tree. */
  opening?: string
  /** The counts the snapshot is expected to have, so the whole-tree backdrop can be drawn while it loads. */
  expected?: TreeStats | null
  /** Elements over the tree that the whole-tree view keeps the star, the trunk and most of the pile out from under. */
  keepClear?: (HTMLElement | null | undefined)[]
  /**
   * Elements the whole-tree view also treats as `keepClear` when its scale may leave gifts out,
   * measured whether shown or not. A tag stays clear of them while they are shown.
   */
  keepClearThinned?: (HTMLElement | null | undefined)[]
  /** Elements over the tree that the whole-tree view keeps all of the tree out from under. */
  keepOut?: (HTMLElement | null | undefined)[]
  /**
   * Elements over the tree that stay shown while a tag is open, read each time they are measured.
   * The whole-tree view treats them as `keepClear`, and a tag stays clear of them.
   */
  overlays?: () => (HTMLElement | null | undefined)[]
}>()

function boxesOf(elements: (HTMLElement | null | undefined)[]) {
  const box = canvas.value?.getBoundingClientRect()
  if (!box) return []
  return elements.filter(el => !!el).map((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.left - box.left, y: r.top - box.top, width: r.width, height: r.height }
  })
}

const emit = defineEmits<{
  ready: [info: { buildMs: number, firstFrameMs: number }]
  thinned: [thinned: boolean]
  /** The `keepClear` elements to hide while the selected gift's tag needs their room. */
  yield: [elements: HTMLElement[]]
}>()

const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const surface = useTemplateRef<HTMLDivElement>('surface')
const tagElement = useTemplateRef<HTMLDivElement>('tag')
const controls = useTemplateRef<HTMLDivElement>('controls')
const motion = useTreeMotion()
const lookup = useGiftLookup()
const text = useGiftText()

const drawn = shallowRef(false)
const hovered = shallowRef(-1)
const selected = shallowRef(-1)
const keepHover = shallowRef(false)
const tagGift = shallowRef<Gift | null | undefined>(undefined)
const tagError = shallowRef(false)
/** Whether the gift at `activeIndex` is still being fetched, so the tag is not placed for it yet. */
const tagWaiting = shallowRef(false)
const tagPosition = shallowRef({ left: 0, top: 0, side: 'right' as 'left' | 'right' | 'below' | 'above' })
const tagCovered = shallowRef(false)
const announcement = shallowRef('')
const keyboardHint = shallowRef(false)
const zoomState = shallowRef({ in: true, out: true })
const starHovered = shallowRef(false)
/** Where the star's note sits, in CSS pixels relative to the canvas: just below and right of the star. */
const starNotePosition = shallowRef({ left: 0, top: 0 })
let lastSource: TreeSelectSource = 'pointer'
let cameraFrame = 0
let thinnedTimer: ReturnType<typeof setTimeout> | undefined
let isThinned = false

/** Says to zoom in a moment after the view settles, so it follows any zoom announcement. */
function announceThinned() {
  clearTimeout(thinnedTimer)
  thinnedTimer = setTimeout(() => {
    announcement.value = copy.thinned
  }, 600)
}
const copy = useTreeCopy()

const activeIndex = computed(() => selected.value !== -1 ? selected.value : hovered.value)
const pinned = computed(() => selected.value !== -1)
/** Whether the tag has a gift, or the news that it has none, to show. Until then it is hidden, so that it is first seen at the size it keeps. */
const tagShown = computed(() => tagGift.value !== undefined || tagError.value)

const view = useTreeView(canvas, {
  onHover(index) {
    if (index === -1 && keepHover.value) return
    hovered.value = index
  },
  onStarHover(hovered) {
    starHovered.value = hovered
    if (hovered) placeStarNote()
  },
  onStarActivate() {
    if (star) navigateTo(`/to/${star.login}`)
  },
  onSelect(index, source) {
    lastSource = source === 'revert' ? 'pointer' : source
    selected.value = index
    if (index === -1 && source !== 'revert') announcement.value = 'No gift selected.'
    else if (source === 'revert' && announcement.value === 'No gift selected.') announcement.value = ''
  },
  onActivate(index) {
    const id = view.engine()?.scene?.ids[index]
    if (id) navigateTo(`/gift/${id}`)
  },
  onCamera() {
    lastCamera = performance.now()
    if (cameraFrame) return
    if (pinned.value) settleTagSoon()
    cameraFrame = requestAnimationFrame(() => {
      cameraFrame = 0
      placeTag()
      if (starHovered.value) placeStarNote()
      const engine = view.engine()
      if (engine) zoomState.value = { in: engine.canZoomIn, out: engine.canZoomOut }
    })
  },
  onReady(info) {
    drawn.value = true
    if (opening && selected.value !== -1 && view.engine()?.scene?.ids[selected.value] === opening) {
      surface.value?.focus({ preventScroll: true })
    }
    emit('ready', info)
    nextTick(() => placeTag(true))
  },
  onThinned(thinned) {
    emit('thinned', thinned)
    isThinned = thinned
    clearTimeout(thinnedTimer)
    if (thinned) announceThinned()
  },
  keepClear: () => boxesOf([...keepClear, controls.value, ...overlays?.() ?? []]),
  keepClearThinned: () => boxesOf(keepClearThinned),
  keepOut: () => boxesOf(keepOut),
})

function placeStarNote() {
  const rect = view.engine()?.starRect()
  if (!rect) return
  starNotePosition.value = { left: Math.round(rect.x + rect.width), top: Math.round(rect.y + rect.height * 0.75) }
}

let shown: TreeSnapshot | null = null
let lastCamera = 0
let stillTimer: ReturnType<typeof setTimeout> | undefined
/** How long the camera stays still before a refreshed tree replaces the drawn one, which takes a long task. */
const STILL_MS = 600

function whenStill(apply: () => void) {
  clearTimeout(stillTimer)
  const wait = view.engine()?.held ? STILL_MS : lastCamera + STILL_MS - performance.now()
  if (wait <= 0) apply()
  else stillTimer = setTimeout(() => whenStill(apply), wait)
}

watch(view.ready, (ready) => {
  if (ready && !snapshot && expected) view.prepare(expected)
}, { immediate: true })

watch(() => view.ready.value && snapshot, (value) => {
  if (!value) return
  if (!shown) {
    view.setData(value, opening)
    shown = value
    sceneTick.value++
    return
  }
  whenStill(() => {
    const added = treeSnapshotAdditions.get(value) ?? snapshotChanges(shown!, value).added.map(gift => gift.id)
    view.updateData(value)
    view.launchStars(added)
    shown = value
    sceneTick.value++
  })
}, { immediate: true })

watch(motion.playing, playing => view.setMotion(playing), { immediate: true })

watch(activeIndex, async (index) => {
  tagError.value = false
  const id = index === -1 ? undefined : view.engine()?.scene?.ids[index]
  if (!id) {
    tagGift.value = undefined
    tagWaiting.value = false
    setYielded([])
    return
  }
  const known = lookup.cached(id)
  tagWaiting.value = known === undefined
  // A selected tag keeps the gift it shows until the next one arrives, as hiding it would take the focus from its buttons.
  if (known !== undefined || !pinned.value) tagGift.value = known
  await nextTick()
  placeTag(true)
  try {
    const gift = await lookup.load(id)
    if (activeIndex.value !== index) return
    tagGift.value = gift
    tagWaiting.value = false
    if (selected.value === index && stepNote) {
      announcement.value = gift ? `${stepNote}. ${text.summary(gift)}` : `${stepNote}. This gift has been removed.`
      stepNote = ''
    }
    else if (selected.value === index && lastSource !== 'pointer') {
      announcement.value = gift ? `${text.summary(gift)} Press Enter to open its page.` : 'This gift has been removed.'
    }
  }
  catch {
    if (activeIndex.value !== index) return
    tagGift.value = undefined
    tagError.value = true
    tagWaiting.value = false
  }
  await nextTick()
  placeTag(true)
})

const tagSize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => placeTag(true))
watch(tagElement, (element, previous) => {
  if (previous) tagSize?.unobserve(previous)
  if (element) tagSize?.observe(element)
})

const sequence = useTreeSequence()
const sceneTick = shallowRef(0)
let stepNote = ''

/** The listed gifts that are on the tree, in order. */
function onTree(): string[] {
  const scene = view.engine()?.scene
  return scene ? sequence.ids.value.filter(id => scene.indexOf(id) !== -1) : []
}

const stepper = computed(() => {
  void sceneTick.value
  const id = selected.value === -1 ? undefined : view.engine()?.scene?.ids[selected.value]
  const ids = onTree()
  const at = id ? ids.indexOf(id) : -1
  return at === -1 || ids.length < 2 ? null : { position: at + 1, total: ids.length }
})

function goTo(ids: string[], at: number) {
  const id = ids[at]
  if (!id) return
  stepNote = `${at + 1} of ${ids.length}`
  lastSource = 'focus'
  if (!view.focusGift(id)) stepNote = ''
}

function step(by: number) {
  const ids = onTree()
  const id = view.engine()?.scene?.ids[selected.value]
  const at = id ? ids.indexOf(id) : -1
  if (at === -1) return
  goTo(ids, (at + by + ids.length) % ids.length)
}

function findMine() {
  const ids = onTree()
  const id = selected.value === -1 ? undefined : view.engine()?.scene?.ids[selected.value]
  const at = id ? ids.indexOf(id) : -1
  goTo(ids, at === -1 ? 0 : (at + 1) % ids.length)
}

let settleTimer: ReturnType<typeof setTimeout> | undefined
/** How long the camera rests before the selected gift's tag is given room again. */
const SETTLE_MS = 200

function settleTagSoon() {
  clearTimeout(settleTimer)
  settleTimer = setTimeout(function settle() {
    if (view.engine()?.held) settleTimer = setTimeout(settle, SETTLE_MS)
    else placeTag(true)
  }, SETTLE_MS)
}

/** The `keepClear` elements the selected gift's tag has asked to be hidden. */
const yielded = shallowRef<HTMLElement[]>([])

function setYielded(elements: HTMLElement[]) {
  if (elements.length === yielded.value.length && elements.every(el => yielded.value.includes(el))) return
  yielded.value = elements
  emit('yield', elements)
}

/**
 * Puts the tag beside its gift, inside the view and clear of the panels, the controls, the
 * overlays and the footer. With `settle`, for a selected gift, the camera may move a little to
 * make room, and the panels may be hidden when no move is enough, with the gift kept out from
 * under them where a move allows. The tag itself is hidden while no place keeps it out from
 * under the overlays.
 */
function placeTag(settle = false) {
  const engine = view.engine()
  const index = activeIndex.value
  if (index === -1) setYielded([])
  if (!engine?.scene || index === -1 || !surface.value) return
  const tag = tagElement.value
  if (!tag || tagWaiting.value) return
  const box = surface.value.getBoundingClientRect()
  const size = { width: tag.offsetWidth, height: tag.offsetHeight }
  const bounds = { width: box.width, height: box.height }
  const panels = keepClear.filter((el): el is HTMLElement => !!el)
  const notes = (hidden: HTMLElement[]) => isThinned ? keepClearThinned.filter((el): el is HTMLElement => !!el && !hidden.some(panel => panel.contains(el))) : []
  const obstacles = (hidden: HTMLElement[]) => boxesOf([controls.value, ...overlays?.() ?? [], ...panels.filter(el => !hidden.includes(el)), ...notes(hidden), ...keepOut])
  const apply = (placement: { left: number, top: number, side: 'left' | 'right' | 'below' | 'above' }) => {
    tagPosition.value = { left: Math.round(placement.left), top: Math.round(placement.top), side: placement.side }
    tagCovered.value = tagUnder({ x: placement.left, y: placement.top, ...size }, boxesOf(overlays?.() ?? []))
  }
  const inView = engine.isVisible(index)
  if (!settle || !pinned.value || !inView) {
    if (!pinned.value || !inView) setYielded([])
    apply(placeTreeTag(engine.rectOf(index), size, bounds, obstacles(yielded.value)))
    return
  }
  const hiding = [...panels.toReversed().map(el => [el]), ...(panels.length > 1 ? [panels] : [])]
  const tries = [{ hidden: [] as HTMLElement[], mayBeUnder: false }, ...[false, true].flatMap(mayBeUnder => hiding.map(hidden => ({ hidden, mayBeUnder })))]
  for (const [i, { hidden, mayBeUnder }] of tries.entries()) {
    const list = obstacles(hidden)
    const under = mayBeUnder ? [] : boxesOf(hidden)
    let placement = placeTreeTag(engine.rectOf(index), size, bounds, list)
    let clear = placement.clear && !tagUnder(engine.rectOf(index), under)
    if (!clear && !engine.held) {
      const shift = treeTagShift(engine.rectOf(index), size, bounds, list, under)
      if (shift) {
        engine.panByCss(-shift.dx, -shift.dy)
        placement = placeTreeTag(engine.rectOf(index), size, bounds, list)
        clear = placement.clear
      }
    }
    if (clear || i === tries.length - 1) {
      const perf = window.__TREE_PERF__
      if (perf) perf.settledUnderYielded = mayBeUnder
      setYielded(hidden)
      apply(placement)
      return
    }
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.altKey || e.metaKey || e.ctrlKey) return
  keyboardHint.value = true
  if (view.keydown(e)) e.preventDefault()
  if (['+', '=', '-', '_', '0'].includes(e.key)) announceZoom(e.key === '0')
}

function announceZoom(whole = false) {
  const zoom = view.engine()?.zoomStep
  if (!zoom) return
  announcement.value = whole ? `Showing the whole tree, zoom ${zoom.step} of ${zoom.of}.` : `Zoom ${zoom.step} of ${zoom.of}.`
  if (isThinned) announceThinned()
}

function zoomBy(steps: number) {
  view.zoomBy(steps)
  announceZoom()
}

function fit() {
  view.fit()
  announceZoom(true)
}

function closeTag() {
  view.select(-1)
  keepHover.value = false
  hovered.value = -1
  surface.value?.focus()
}

function onTagLeave() {
  keepHover.value = false
  if (view.engine()?.hovered === -1) hovered.value = -1
}

const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']
const DIALOG = 'dialog[open], [role="dialog"], [role="alertdialog"]'
/** Focus targets that Escape belongs to, rather than the tree's selection. */
const INTERACTIVE = 'a[href], button, input, select, textarea, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]:not([tabindex="-1"])'

function takesFirstArrow(e: KeyboardEvent): boolean {
  if (!ARROWS.includes(e.key) || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || e.defaultPrevented) return false
  if (document.activeElement && document.activeElement !== document.body) return false
  if (activeIndex.value !== -1 || document.querySelector(DIALOG)) return false
  const root = document.scrollingElement ?? document.documentElement
  return root.scrollHeight <= root.clientHeight
}

/** Whether the Escape is the page's, with the focus on the body or on anything that is not interactive. */
function escapeIsFree(e: KeyboardEvent): boolean {
  if (e.defaultPrevented) return false
  if (document.querySelector(`${DIALOG}, details[open]`)) return false
  return !document.activeElement?.closest(INTERACTIVE)
}

function onDocumentKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && activeIndex.value !== -1) {
    if (!pinned.value) {
      hovered.value = -1
      keepHover.value = false
    }
    else if (escapeIsFree(e) && view.keydown(e)) {
      e.preventDefault()
    }
  }
  if (takesFirstArrow(e) && surface.value) {
    surface.value.focus({ preventScroll: true })
    onKeydown(e)
  }
}

function onSurfacePointer(e: PointerEvent) {
  if (e.pointerType !== 'mouse') surface.value?.focus({ preventScroll: true, focusVisible: false } as FocusOptions)
}

function onSurfaceFocus() {
  if (surface.value?.matches(':focus-visible')) keyboardHint.value = true
}

/** Gives the tag room again when a disclosure, such as a menu in the overlays, opens or closes. */
function onToggle() {
  placeTag(true)
}

onMounted(() => {
  document.addEventListener('keydown', onDocumentKey)
  document.addEventListener('toggle', onToggle, true)
  if (opening && !treeChanging()) lookup.load(opening).catch(() => {})
})
onBeforeUnmount(() => {
  tagSize?.disconnect()
  clearTimeout(settleTimer)
  clearTimeout(thinnedTimer)
  clearTimeout(stillTimer)
  document.removeEventListener('keydown', onDocumentKey)
  document.removeEventListener('toggle', onToggle, true)
  cancelAnimationFrame(cameraFrame)
})

const activeId = computed(() => activeIndex.value === -1 ? undefined : view.engine()?.scene?.ids[activeIndex.value])

function has(id: string): boolean {
  return (view.engine()?.scene?.indexOf(id) ?? -1) !== -1
}

function focusGift(id: string): boolean {
  const found = view.focusGift(id)
  if (found) surface.value?.focus({ preventScroll: true })
  return found
}

useTreeFocus().registerTreeFocus(focusGift)

defineExpose({ focusGift, has, parseSnapshot: view.parseSnapshot })

const label = computed(() => {
  if (!snapshot) return 'Christmas tree, loading'
  return `Christmas tree with ${snapshot.stats.presents.toLocaleString('en-GB')} presents and ${snapshot.stats.ornaments.toLocaleString('en-GB')} ornaments`
})
</script>

<template>
  <div class="tree-view">
    <div
      ref="surface"
      class="tree-view__surface"
      role="application"
      :aria-label="label"
      aria-describedby="tree-help"
      tabindex="0"
      @pointerdown="onSurfacePointer"
      @keydown="onKeydown"
      @focus="onSurfaceFocus"
      @blur="keyboardHint = false"
    >
      <canvas
        ref="canvas"
        class="tree-view__canvas"
        aria-hidden="true"
      />
    </div>
    <p
      id="tree-help"
      class="visually-hidden"
    >
      <template v-if="star">
        {{ copy.starOfTheDay }} {{ star.login }}.
      </template>
      Arrow keys move from gift to gift and read its tag. Shift with an arrow key pans. Plus and minus zoom, zero shows the whole tree, Enter opens the selected gift's page and Escape clears the selection. Scroll or pinch to zoom, drag to pan, and double-click or double-tap to zoom in. Every gift is also listed on the All gifts page.
    </p>
    <p
      v-if="keyboardHint"
      class="tree-view__hint frame"
      aria-hidden="true"
    >
      <kbd>←↑↓→</kbd> next gift <kbd>⇧</kbd>+arrows pan <kbd>+</kbd><kbd>−</kbd> zoom <kbd>0</kbd> whole tree <kbd>Enter</kbd> open
    </p>
    <p
      v-if="star && starHovered"
      class="tree-view__star-note frame"
      aria-hidden="true"
      :style="{ left: `${starNotePosition.left}px`, top: `${starNotePosition.top}px` }"
    >
      {{ copy.starOfTheDay }} <strong>{{ star.login }}</strong>
    </p>
    <div
      class="visually-hidden"
      role="status"
    >
      {{ announcement }}
    </div>

    <div
      v-if="activeId && drawn"
      ref="tag"
      class="tree-view__tag"
      :class="{ 'tree-view__tag--covered': tagCovered, 'tree-view__tag--waiting': !tagShown }"
      :style="{ left: `${tagPosition.left}px`, top: `${tagPosition.top}px` }"
      @pointerenter="keepHover = true"
      @pointerleave="onTagLeave"
    >
      <TreeTag
        :gift="tagGift ?? undefined"
        :string="tagPosition.side === 'right' ? 'left' : tagPosition.side === 'left' ? 'right' : 'none'"
      >
        <p v-if="tagGift === null">
          This gift has been removed.
        </p>
        <p v-else-if="tagError">
          This tag could not be loaded. Select the gift again to retry.
        </p>
        <div
          v-if="pinned"
          class="tree-view__tag-actions"
        >
          <div
            v-if="stepper"
            class="tree-view__stepper"
            role="group"
            aria-label="Your gifts"
          >
            <button
              type="button"
              class="tree-view__step"
              aria-label="Previous of your gifts"
              @click="step(-1)"
            >
              <TreeIcon name="previous" />
            </button>
            <span>{{ stepper.position }} of {{ stepper.total }}</span>
            <button
              type="button"
              class="tree-view__step"
              aria-label="Next of your gifts"
              @click="step(1)"
            >
              <TreeIcon name="next" />
            </button>
          </div>
          <NuxtLink :to="`/gift/${activeId}`">
            Open this gift's page
          </NuxtLink>
          <button
            type="button"
            class="tree-view__tag-close"
            aria-label="Close tag"
            @click="closeTag"
          >
            <TreeIcon name="close" />
          </button>
        </div>
      </TreeTag>
    </div>

    <div
      ref="controls"
      class="tree-view__controls"
      role="group"
      aria-label="Tree view"
    >
      <button
        type="button"
        class="button button--icon"
        aria-label="Zoom in"
        :disabled="!zoomState.in"
        @click="zoomBy(1)"
      >
        <TreeIcon name="plus" />
      </button>
      <button
        type="button"
        class="button button--icon"
        aria-label="Zoom out"
        :disabled="!zoomState.out"
        @click="zoomBy(-1)"
      >
        <TreeIcon name="minus" />
      </button>
      <button
        type="button"
        class="button button--icon"
        aria-label="Show the whole tree"
        @click="fit()"
      >
        <TreeIcon name="fit" />
      </button>
      <button
        v-if="sequence.ids.value.length"
        type="button"
        class="button tree-view__find"
        @click="findMine"
      >
        Find mine
      </button>
      <button
        type="button"
        class="button tree-view__snow"
        :aria-label="`${motion.playing.value ? 'Pause' : 'Play'} snow`"
        @click="motion.toggle()"
      >
        <TreeIcon :name="motion.playing.value ? 'pause' : 'play'" />
        <span class="tree-view__wide">{{ motion.playing.value ? 'Pause' : 'Play' }} snow</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.tree-view {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--color-page);
}

.tree-view__surface {
  position: absolute;
  inset: 0;
}

.tree-view__surface:focus-visible {
  outline: var(--unit) solid var(--color-accent-strong);
  outline-offset: calc(var(--unit) * -2);
}

.tree-view__canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  cursor: grab;
  image-rendering: pixelated;
}

.tree-view__hint {
  position: absolute;
  top: 1rem;
  left: 50%;
  translate: -50% 0;
  max-width: calc(100% - 2rem);
  padding: 0.25rem 0.75rem;
  font-size: 0.875rem;
  pointer-events: none;
  text-align: center;
}

.tree-view__star-note {
  position: absolute;
  max-width: min(18rem, calc(100% - 2rem));
  padding: 0.25rem 0.75rem;
  font-size: 0.875rem;
  pointer-events: none;
}

.tree-view__star-note strong {
  color: var(--color-accent-strong);
}

.tree-view__hint kbd {
  font: 700 0.875rem var(--font-body);
  color: var(--color-accent-strong);
  margin-inline: 0.125rem;
}

.tree-view__tag {
  position: absolute;
  z-index: 2;
  width: min(18rem, calc(100% - 1rem));
}

.tree-view__tag--covered,
.tree-view__tag--waiting {
  visibility: hidden;
}

.tree-view__tag-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  margin-top: 0.25rem;
}

.tree-view__stepper {
  display: flex;
  flex-basis: 100%;
  align-items: center;
  gap: 0.5rem;
}

.tree-view__step {
  display: grid;
  place-items: center;
  width: 2.25rem;
  height: 2.25rem;
  padding: 0;
  border: var(--unit) solid var(--color-ink);
  background: transparent;
  color: var(--color-ink);
  cursor: pointer;
}

.tree-view__step:hover {
  background: var(--color-ink);
  color: var(--color-paper);
}

.tree-view__step:focus-visible {
  outline-color: var(--color-ink);
}

.tree-view__tag-actions a {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding: 0.25rem 0.75rem;
  border: var(--unit) solid var(--color-ink);
  color: inherit;
  font-weight: 700;
  text-decoration: none;
}

.tree-view__tag-actions a:hover {
  background: var(--color-ink);
  color: var(--color-paper);
}

.tree-view__tag-close {
  display: grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  margin: -0.5rem -0.5rem -0.5rem 0;
  border: 0;
  background: transparent;
  color: var(--color-ink);
  cursor: pointer;
}

.tree-view__tag-close:focus-visible,
.tree-view__tag-actions a:focus-visible {
  outline-color: var(--color-ink);
}

@media (width < 40rem) {
  .tree-view__wide {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .tree-view__snow {
    padding: 0.25rem;
  }
}

.tree-view__controls {
  /* The toast for gifts that arrived since the last visit sits above these. */
  anchor-name: --tree-view-controls;
  position: absolute;
  z-index: 3;
  right: 1rem;
  bottom: 1rem;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.375rem;
  max-width: calc(100% - 2rem);
}

@media (width >= 80rem) and (height >= 40rem) {
  .tree-view__controls > :not(.tree-view__find) {
    grid-row: 2;
  }

  .tree-view__controls:has(.tree-view__find) {
    display: grid;
    justify-content: end;
  }

  .tree-view__find {
    grid-area: 1 / 4 / 2 / 5;
    justify-self: end;
  }
}
</style>
