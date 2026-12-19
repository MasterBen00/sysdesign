<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { compareOutage, MAX_EXPERIMENT_SECS } from '@shared/sim/outage'
import { fmtMs, fmtNum, fmtSec } from '@shared/format'
import type { Design } from '@shared/sim/types'

const props = defineProps<{ design: Design; initialNodeId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const components = props.design.nodes.filter((node) => node.kind !== 'client')
const nodeId = ref(components.find((node) => node.id === props.initialNodeId)?.id ?? components[0]?.id ?? '')
const durationSec = ref(Math.floor(Math.min(props.design.traffic.durationSec, MAX_EXPERIMENT_SECS)))
const startSec = ref(Math.min(20, Math.max(1, Math.floor(durationSec.value / 4))))
const failureSec = ref(Math.min(15, Math.max(1, Math.floor(durationSec.value / 4))))
const result = shallowRef<ReturnType<typeof compareOutage>>()
const error = ref('')
const running = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

function run() {
  running.value = true
  error.value = ''
  result.value = undefined
  const outage = { nodeId: nodeId.value, startSec: startSec.value, durationSec: failureSec.value }
  const duration = durationSec.value
  timer = setTimeout(() => {
    try { result.value = compareOutage(props.design, outage, duration) }
    catch (cause) { error.value = cause instanceof Error ? cause.message : 'Could not run the outage comparison.' }
    finally { running.value = false }
  }, 20)
}

watch([nodeId, durationSec, startSec, failureSec], () => {
  error.value = ''
  result.value = undefined
})
onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="outage-title"
            class="card m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl overflow-y-auto p-4 text-fg backdrop:bg-black/65 sm:p-6"
            @close="emit('close')">
      <h2 id="outage-title" class="font-display text-xl font-semibold">Compare a component outage</h2>
      <p class="mt-2 text-sm text-muted">Run the same design twice with the same seed and arrivals. In one run, a component stops serving traffic and then returns. Load balancers skip an unavailable backend.</p>
      <form class="mt-4 space-y-4" @submit.prevent="run">
        <fieldset :disabled="running" class="space-y-3">
          <label class="block text-sm">Component
            <select v-model="nodeId" class="field mt-1" autofocus>
              <option v-for="node in components" :key="node.id" :value="node.id">{{ node.label }}</option>
            </select>
          </label>
          <div class="grid gap-3 sm:grid-cols-3">
            <label class="text-sm">Fail at (s)<input v-model.number="startSec" class="field mt-1" type="number" min="1" required /></label>
            <label class="text-sm">Outage length (s)<input v-model.number="failureSec" class="field mt-1" type="number" min="1" required /></label>
            <label class="text-sm">Run through (s)<input v-model.number="durationSec" class="field mt-1" type="number" min="5" :max="MAX_EXPERIMENT_SECS" required /></label>
          </div>
        </fieldset>
        <div class="flex flex-wrap gap-2">
          <button type="submit" class="btn btn-primary" :disabled="running || !components.length">{{ running ? 'Running comparison…' : 'Run comparison' }}</button>
          <button type="button" class="btn btn-ghost" @click="dialog?.close()">Close</button>
        </div>
      </form>
      <p v-if="error" class="mt-3 text-sm text-s-bad" role="alert">{{ error }}</p>
      <div v-if="result" class="mt-5 space-y-3" aria-live="polite">
        <table class="w-full text-left text-sm">
          <caption class="sr-only">Baseline and outage results</caption>
          <thead><tr class="border-b border-line text-muted">
            <th scope="col" class="py-2">Metric</th><th scope="col" class="py-2">Baseline</th><th scope="col" class="py-2">Outage</th>
          </tr></thead>
          <tbody>
            <tr class="border-b border-line"><th scope="row" class="py-2 font-medium">Successful p99</th><td>{{ result.baseline.p99 === null ? '—' : fmtMs(result.baseline.p99) }}</td><td>{{ result.outage.p99 === null ? '—' : fmtMs(result.outage.p99) }}</td></tr>
            <tr class="border-b border-line"><th scope="row" class="py-2 font-medium">Dropped requests</th><td>{{ fmtNum(result.baseline.dropped, 0) }}</td><td>{{ fmtNum(result.outage.dropped, 0) }}</td></tr>
            <tr><th scope="row" class="py-2 font-medium">Time to recover</th><td>—</td><td>{{ result.recoverySec === null ? 'Beyond this run' : fmtSec(result.recoverySec) }}</td></tr>
          </tbody>
        </table>
        <p class="text-xs text-muted">Dropped includes errors and throttling. Recovery counts from when the component returns and requires three consecutive seconds within one percentage point of the baseline served rate and within one second of baseline queue lag.</p>
      </div>
    </dialog>
  </Teleport>
</template>
