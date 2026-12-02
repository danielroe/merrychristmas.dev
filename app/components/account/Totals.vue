<script setup lang="ts">
import type { SponsorshipTotals, TotalsBucket } from '#shared/utils/account/types'

const props = defineProps<{
  totals: SponsorshipTotals
}>()

const count = new Intl.NumberFormat('en-GB')
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

const scopes = computed(() => [
  { id: 'christmas', label: 'New this Christmas', value: props.totals.christmas },
  { id: 'all', label: 'Everything under the tree', value: props.totals.all },
])

function sponsorships(bucket: TotalsBucket) {
  return `${count.format(bucket.count)} ${bucket.count === 1 ? 'sponsorship' : 'sponsorships'}`
}
</script>

<template>
  <section
    class="totals frame"
    aria-labelledby="totals-heading"
  >
    <h2 id="totals-heading">
      Totals
    </h2>
    <p>Only accounts on the allowlist see these. Each amount is what GitHub reported when the sponsorship was placed.</p>
    <div class="totals__scopes">
      <div
        v-for="scope in scopes"
        :key="scope.id"
        class="totals__scope"
      >
        <h3 :id="`totals-${scope.id}`">
          {{ scope.label }}
        </h3>
        <dl :aria-labelledby="`totals-${scope.id}`">
          <div
            v-for="plan in [{ label: 'Monthly', bucket: scope.value.monthly }, { label: 'One-time', bucket: scope.value.oneTime }]"
            :key="plan.label"
          >
            <dt>{{ plan.label }}</dt>
            <dd>
              <strong>{{ dollars.format(plan.bucket.cents / 100) }}</strong>
              <span>{{ sponsorships(plan.bucket) }}</span>
              <span v-if="plan.bucket.unpriced > 0">{{ count.format(plan.bucket.unpriced) }} without an amount</span>
            </dd>
          </div>
        </dl>
      </div>
    </div>
  </section>
</template>

<style scoped>
.totals {
  display: grid;
  gap: 0.75rem;
  padding: 1rem;
}

h2 {
  font-family: var(--font-display);
  font-size: 2.25rem;
}

.totals p,
.totals dt,
.totals dd span {
  color: var(--color-text-soft);
}

.totals__scopes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
  gap: 1rem 2rem;
}

.totals__scope {
  display: grid;
  gap: 0.5rem;
  align-content: start;
}

h3 {
  font-size: 1rem;
  font-weight: 700;
}

dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1rem;
  margin: 0;
}

dt {
  font-size: 0.9375rem;
}

dd {
  display: grid;
  gap: 0.125rem;
  margin: 0;
}

dd span {
  font-size: 0.9375rem;
}
</style>
