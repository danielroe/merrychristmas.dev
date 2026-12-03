<script setup lang="ts">
import { signInHref } from '#shared/utils/account/sign-in'
import { giftDescription } from '#shared/utils/art/description'
import { parcelImage } from '#shared/utils/art/parcel'
import { artRenderer } from '#shared/utils/art/style'
import { avatarSources } from '#shared/utils/avatar'
import { sponsorsUrl } from '#shared/utils/discovery/rank'
import type { GiveFlow } from '~/composables/useDiscoverGive'

const { flow } = defineProps<{
  /** The flow to show, or null to close. */
  flow: GiveFlow | null
}>()

const emit = defineEmits<{
  'close': []
  'followed': []
  'checkAgain': []
  'place': []
  'update:anonymous': [anonymous: boolean]
}>()

const id = useId()
const route = useRoute()
const dialog = useTemplateRef('dialog')
const title = useTemplateRef('title')
const { focusGift } = useTreeFocus()
const { playing } = useTreeMotion()
/** The control that opened the dialog, which gets focus back when it closes. */
let invoker: HTMLElement | null = null
/** Set while the dialog is closed from here, so the close is not reported back as a request. */
let closingQuietly = false

const shown = shallowRef<GiveFlow | null>(flow)
watch(() => flow, (next) => {
  if (next) shown.value = next
})

const login = computed(() => shown.value?.recipient.login ?? '')
const phase = computed(() => shown.value?.phase ?? 'explain')
const heading = computed(() => phase.value === 'found' || phase.value === 'placed' ? `Your present for ${login.value}` : `Give a present to ${login.value}`)
const locked = computed(() => shown.value?.sponsorship?.isPrivate === true)
const anonymous = computed(() => shown.value?.anonymous === true)
/** Stands in for an anonymous present, at the size of the public one, until its wrapping is public. */
const parcel = computed(() => {
  const sponsorship = shown.value?.sponsorship
  return sponsorship ? parcelImage(artRenderer.giftSize(giftDescription(sponsorship.id, 'present'))) : null
})
const PARCEL_LABEL = 'A plain parcel in brown paper and string. An anonymous present is wrapped when it reaches the tree.'

const status = computed(() => {
  const current = shown.value
  if (!current) return ''
  if (current.phase === 'waiting') {
    if (current.watch === 'expired') return `No sponsorship yet. Once you have sponsored ${login.value}, check again.`
    if (current.watch === 'failed') return 'Your sign-in has run out. Sign in again to carry on.'
    return `Waiting for your sponsorship of ${login.value}. Finish on GitHub, then come back to this tab.`
  }
  if (current.phase === 'found') return `Your sponsorship of ${login.value} is here.`
  if (current.phase === 'placed') return current.pending ? 'Placed. It will appear on the tree within a few hours.' : 'Placed. It is under the tree.'
  return ''
})

function open() {
  const element = dialog.value
  if (!element) return
  if (element.open && !element.matches(':modal')) {
    closingQuietly = true
    element.close()
    closingQuietly = false
  }
  if (!element.open) {
    invoker ??= document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null
    element.showModal()
  }
}

function close() {
  const element = dialog.value
  if (element?.open) {
    closingQuietly = true
    element.close()
    closingQuietly = false
  }
  returnFocus()
}

function returnFocus() {
  const target = invoker
  invoker = null
  if (target?.isConnected && !dialog.value?.contains(document.activeElement) && document.activeElement !== target) {
    target.focus({ preventScroll: true })
  }
}

function onClose() {
  if (closingQuietly) return
  returnFocus()
  emit('close')
}

/** Records the control that opened the dialog. Call it before the flow is shown. */
function setInvoker(element: HTMLElement | null) {
  invoker = element
}

defineExpose({ setInvoker })

watch(() => flow, async (next) => {
  await nextTick()
  if (next) open()
  else close()
}, { flush: 'post' })

watch(phase, async () => {
  await nextTick()
  if (dialog.value?.open && !dialog.value.contains(document.activeElement)) title.value?.focus()
})

onMounted(() => {
  if (flow) open()
})

onActivated(() => {
  if (flow) open()
})

function onFollow(event: MouseEvent) {
  if (event.button <= 1) emit('followed')
}

function showOnTree(giftId: string) {
  close()
  void focusGift(giftId)
}
</script>

<template>
  <dialog
    ref="dialog"
    class="give frame"
    :aria-labelledby="shown ? `${id}-title` : undefined"
    @close="onClose"
  >
    <div
      v-if="shown"
      class="give__body"
    >
      <div class="give__head">
        <img
          v-bind="avatarSources(shown.recipient.avatarUrl, 48)"
          class="give__avatar"
          alt=""
          width="48"
          height="48"
        >
        <h1
          :id="`${id}-title`"
          ref="title"
          class="give__title"
          tabindex="-1"
          autofocus
        >
          {{ heading }}
        </h1>
        <button
          type="button"
          class="button button--icon give__close"
          aria-label="Close"
          @click="dialog?.close()"
        >
          <TreeIcon name="close" />
        </button>
      </div>

      <template v-if="phase === 'explain' || phase === 'waiting'">
        <ol class="give__steps">
          <li :class="{ 'give__step--done': phase === 'waiting' }">
            Sponsor {{ login }} on GitHub, monthly or just once. Amounts are never shown here.
          </li>
          <li>Come back to this tab.</li>
          <li>Your present is waiting here, ready to go under the tree.</li>
        </ol>
        <p class="give__go">
          <a
            :id="`${id}-sponsor`"
            class="button"
            :class="{ 'button--primary': phase === 'explain' }"
            :href="sponsorsUrl(login)"
            target="_blank"
            rel="noopener"
            :aria-describedby="`${id}-tab`"
            @click="onFollow"
            @auxclick="onFollow"
          >Sponsor {{ login }} on GitHub</a>
          <span
            :id="`${id}-tab`"
            class="give__hint"
          >Opens in a new tab.</span>
        </p>
      </template>

      <div
        v-else-if="shown.preview"
        class="give__gift"
      >
        <div class="give__stage">
          <div
            v-if="shown.previews.public && (phase === 'found' || (shown.giftId && !anonymous))"
            class="give__layer"
            :class="{ 'give__layer--off': anonymous }"
          >
            <TreeSprite
              :id="shown.giftId ?? shown.previews.public.id"
              kind="present"
              :scale="5"
            />
          </div>
          <div
            v-if="parcel && (phase === 'found' || anonymous)"
            class="give__layer"
            :class="{ 'give__layer--off': !anonymous }"
          >
            <svg
              class="give__parcel"
              :width="parcel.width * 5"
              :height="parcel.height * 5"
              :viewBox="`0 0 ${parcel.width} ${parcel.height}`"
              shape-rendering="crispEdges"
              role="img"
              :aria-label="PARCEL_LABEL"
              focusable="false"
            >
              <path
                v-for="path in parcel.paths"
                :key="path.color"
                :fill="path.color"
                :d="path.d"
              />
            </svg>
          </div>
        </div>
        <div class="give__tags">
          <TreeTag
            v-if="shown.previews.public && (phase === 'found' || !anonymous)"
            class="give__layer"
            :class="{ 'give__layer--off': anonymous }"
            :gift="shown.previews.public"
            :titled="false"
            :all-gifts="false"
          />
          <TreeTag
            v-if="shown.previews.anonymous && (phase === 'found' || anonymous)"
            class="give__layer"
            :class="{ 'give__layer--off': !anonymous }"
            :gift="shown.previews.anonymous"
            :titled="false"
            :all-gifts="false"
          />
        </div>
      </div>

      <div
        class="give__state"
        :class="{ 'give__state--waiting': phase === 'waiting' && shown.watch === 'watching', 'give__state--playing': playing }"
      >
        <span
          v-if="phase === 'waiting'"
          class="give__dots"
          aria-hidden="true"
        ><span /><span /><span /></span>
        <p role="status">
          {{ status }}
        </p>
      </div>

      <p
        v-if="phase === 'waiting'"
        class="give__hint"
      >
        GitHub can take up to 10 minutes to show it. You can close this dialog and come back to 'Your gifts' later to see it.
      </p>

      <p v-if="phase === 'waiting' && shown.watch === 'expired'">
        <button
          type="button"
          class="button"
          @click="emit('checkAgain')"
        >
          Check again
        </button>
      </p>
      <p v-else-if="phase === 'waiting' && shown.watch === 'failed'">
        <a
          class="button"
          :href="signInHref(route.path)"
        >Sign in again</a>
      </p>

      <template v-if="phase === 'found' && shown.sponsorship">
        <p
          v-if="shown.sponsorship.declined"
          class="give__note"
        >
          {{ login }} removed this present from the tree, so it cannot be placed again.
        </p>
        <template v-else>
          <p
            v-if="shown.error"
            class="give__error"
            role="alert"
          >
            {{ shown.error }}
          </p>
          <div class="give__choice">
            <p class="give__check">
              <input
                :id="`${id}-anonymous`"
                type="checkbox"
                :checked="anonymous"
                :disabled="locked"
                :aria-describedby="locked ? `${id}-private ${id}-anonymous-hint` : `${id}-anonymous-hint`"
                @change="emit('update:anonymous', ($event.target as HTMLInputElement).checked)"
              >
              <label :for="`${id}-anonymous`">Place anonymously</label>
            </p>
            <p
              v-if="locked"
              :id="`${id}-private`"
              class="give__hint"
            >
              Your sponsorship is private on GitHub, so its present can only be anonymous.
            </p>
            <div class="give__hints">
              <p
                :id="anonymous ? `${id}-anonymous-hint` : undefined"
                class="give__hint give__layer"
                :class="{ 'give__layer--off': !anonymous }"
              >
                It will show {{ login }}’s name and not yours. Its wrapping stays a surprise until it reaches the tree, within a few hours.
              </p>
              <p
                :id="anonymous ? undefined : `${id}-anonymous-hint`"
                class="give__hint give__layer"
                :class="{ 'give__layer--off': anonymous }"
              >
                It will show your name and {{ login }}’s.
              </p>
            </div>
          </div>
          <p>
            <button
              type="button"
              class="button button--primary"
              @click="emit('place')"
            >
              Place under the tree
            </button>
          </p>
        </template>
      </template>

      <template v-if="phase === 'placed'">
        <p class="give__actions">
          <a
            v-if="shown.giftId && !anonymous"
            class="button button--primary"
            :href="`/?gift=${shown.giftId}`"
            @click.prevent="showOnTree(shown.giftId)"
          >Show it on the tree</a>
          <NuxtLink
            v-else
            class="button"
            to="/me"
          >
            See it on your page
          </NuxtLink>
          <button
            type="button"
            class="button"
            @click="dialog?.close()"
          >
            Back to the list
          </button>
        </p>
        <GiftShare
          v-if="shown.giftId && !anonymous && shown.preview"
          :gift="{ ...shown.preview, id: shown.giftId }"
        />
      </template>
    </div>
  </dialog>
</template>

<style scoped>
.give {
  width: min(100% - 2rem, 34rem);
  max-height: calc(100dvh - 2rem);
  padding: 0;
  color: var(--color-text);
}

.give:modal {
  overscroll-behavior: contain;
}

.give::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: color-mix(in srgb, var(--color-ink) 78%, transparent);
}

.give__body {
  display: grid;
  gap: 1.25rem;
  padding: 1.25rem 1.25rem 1.5rem;
}

.give__head {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 0.75rem;
  align-items: center;
}

.give__avatar {
  width: 3rem;
  height: 3rem;
  background: var(--color-text-muted);
  outline: var(--unit) solid var(--color-ink);
}

.give__title {
  font-family: var(--font-display);
  font-size: 2rem;
  line-height: 1;
  overflow-wrap: anywhere;
}

.give__title:focus-visible {
  outline-offset: 0.25rem;
}

.give__close {
  align-self: start;
}

.give__steps {
  display: grid;
  gap: 0.625rem;
  margin: 0;
  padding: 0;
  list-style: none;
  counter-reset: step;
}

.give__steps li {
  display: grid;
  grid-template-columns: 2rem minmax(0, 1fr);
  gap: 0.75rem;
  align-items: baseline;
  counter-increment: step;
}

.give__steps li::before {
  content: counter(step);
  display: grid;
  place-items: center;
  width: 2rem;
  height: 2rem;
  border: calc(var(--unit) * 2) solid transparent;
  border-image: var(--border-panel);
  background: var(--color-panel-raised) padding-box;
  font: 1.5rem/1 var(--font-label);
  color: var(--color-accent-strong);
}

.give__steps .give__step--done::before {
  border-image: var(--border-primary);
  background-color: var(--color-accent);
  color: var(--color-ink);
}

.give__go {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  max-width: none;
}

.give__hint {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.give__gift {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0 1.25rem;
  align-items: center;
  --tag-string: 1.25rem;
}

.give__stage > .give__layer,
.give__tags > .give__layer,
.give__hints > .give__layer {
  grid-area: 1 / 1;
}

.give__tags,
.give__hints {
  display: grid;
  min-width: 0;
}

.give__stage > .give__layer {
  align-self: end;
  justify-self: center;
}

.give__layer--off {
  visibility: hidden;
}

.give__parcel {
  display: block;
  flex: none;
  max-width: none;
}

.give__stage {
  display: grid;
  place-items: end center;
  min-width: 7.5rem;
  min-height: 8.5rem;
  padding: 1rem 0.75rem 0.75rem;
  background:
    linear-gradient(to top, var(--color-text-soft) 0 0.75rem, var(--color-text-muted) 0.75rem 1rem, transparent 1rem),
    var(--color-page);
  border: var(--unit) solid var(--color-ink);
}

.give__state {
  display: flex;
  gap: 0.75rem;
  align-items: center;
}

.give__state p {
  font-weight: 700;
}

.give__state p:empty {
  display: none;
}

.give__dots {
  display: inline-flex;
  flex: none;
  gap: calc(var(--unit) * 2);
}

.give__dots span {
  width: calc(var(--unit) * 3);
  height: calc(var(--unit) * 3);
  background: var(--color-accent);
}

@media (prefers-reduced-motion: no-preference) {
  .give__state--waiting.give__state--playing .give__dots span {
    animation: give-wait 1.2s steps(1, end) infinite;
  }

  .give__state--waiting.give__state--playing .give__dots span:nth-child(2) {
    animation-delay: 0.4s;
  }

  .give__state--waiting.give__state--playing .give__dots span:nth-child(3) {
    animation-delay: 0.8s;
  }
}

@keyframes give-wait {
  0% {
    background: var(--color-accent-strong);
  }

  33% {
    background: var(--color-line);
  }
}

.give__choice {
  display: grid;
  gap: 0.375rem;
}

.give__check {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  min-height: 2.75rem;
}

.give__check input {
  flex: none;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
}

.give__error {
  font-weight: 700;
}

.give__note {
  color: var(--color-text-soft);
}

.give__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  max-width: none;
}

@media (width < 30rem) {
  .give__gift {
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }

  .give__gift :deep(.tree-tag__string) {
    display: none;
  }

  .give__stage {
    min-height: 7rem;
  }

  .give__title {
    font-size: 1.75rem;
  }
}
</style>
