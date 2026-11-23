<script setup lang="ts">
import { computed } from 'vue'
import type { FieldDef } from '@shared/sim/catalog'
import type { PropValue } from '@shared/sim/types'

const props = defineProps<{ field: FieldDef; value: PropValue | undefined; disabled?: boolean }>()
const emit = defineEmits<{ change: [value: PropValue] }>()

const numberValue = computed(() => {
  const f = props.field
  if (f.type !== 'number') return ''
  const v = Number(props.value ?? 0)
  return f.percent ? +(v * 100).toFixed(2) : v
})

function onNumber(e: Event) {
  const f = props.field
  if (f.type !== 'number') return
  const raw = (e.target as HTMLInputElement).value
  let v = parseFloat(raw)
  if (!Number.isFinite(v)) return
  if (f.percent) v = v / 100
  if (f.min !== undefined) v = Math.max(f.min, v)
  if (f.max !== undefined) v = Math.min(f.max, v)
  emit('change', v)
}
</script>

<template>
  <div>
    <div class="mb-1.5 flex items-center justify-between gap-2">
      <label class="label !mb-0" :for="`f-${field.key}`">{{ field.label }}</label>
      <span v-if="field.type === 'number' && (field.unit || field.percent)" class="font-mono text-[0.625rem] text-faint">{{ field.percent ? '%' : field.unit }}</span>
    </div>
    <template v-if="field.type === 'number'">
      <input
        :id="`f-${field.key}`"
        type="number"
        class="field field-sm num"
        :value="numberValue"
        :min="field.percent && field.min !== undefined ? field.min * 100 : field.min"
        :max="field.percent && field.max !== undefined ? field.max * 100 : field.max"
        :step="field.percent && field.step ? +(field.step * 100).toFixed(4) : field.step"
        :disabled="disabled"
        @change="onNumber"
        @keydown.enter="($event.target as HTMLInputElement).blur()"
      />
    </template>
    <select v-else-if="field.type === 'select'" :id="`f-${field.key}`" class="field field-sm" :value="String(value)" :disabled="disabled" @change="emit('change', ($event.target as HTMLSelectElement).value)">
      <option v-for="o in field.options" :key="o.value" :value="o.value">{{ o.label }}</option>
    </select>
    <button
      v-else
      :id="`f-${field.key}`"
      type="button"
      role="switch"
      class="switch"
      :aria-checked="!!value"
      :disabled="disabled"
      @click="emit('change', !value)"
    />
    <p v-if="field.hint" class="mt-1.5 text-[0.6875rem] leading-snug text-faint">{{ field.hint }}</p>
  </div>
</template>
