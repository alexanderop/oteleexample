import type { Span } from '@opentelemetry/api'
import { SpanStatusCode } from '@opentelemetry/api'
import { getCurrentInstance, onBeforeMount, onBeforeUnmount, onBeforeUpdate, onMounted, onUpdated } from 'vue'
import { getTracer } from '~/utils/tracing'

export function useComponentTracing(componentName?: string) {
  const instance = getCurrentInstance()
  const name = componentName || instance?.type?.__name || instance?.type?.name || 'Unknown'
  const tracer = getTracer('pokedex-component')

  let mountSpan: Span | null = null
  let updateSpan: Span | null = null

  function endSpan(span: Span | null): null {
    if (span) {
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
    }
    return null
  }

  onBeforeMount(() => {
    mountSpan = tracer.startSpan('vue.component.mount', {
      attributes: { 'component.name': name },
    })
  })

  onMounted(() => {
    mountSpan = endSpan(mountSpan)
  })

  onBeforeUpdate(() => {
    updateSpan = tracer.startSpan('vue.component.update', {
      attributes: { 'component.name': name },
    })
  })

  onUpdated(() => {
    updateSpan = endSpan(updateSpan)
  })

  onBeforeUnmount(() => {
    // Clean up any orphaned spans (component destroyed mid-mount or mid-update)
    mountSpan = endSpan(mountSpan)
    updateSpan = endSpan(updateSpan)

    const span = tracer.startSpan('vue.component.unmount', {
      attributes: { 'component.name': name },
    })
    span.setStatus({ code: SpanStatusCode.OK })
    span.end()
  })
}
