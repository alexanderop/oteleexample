import { metrics } from '@opentelemetry/api'

export function getOtelMeter(name = 'nitro-server') {
  return metrics.getMeter(name)
}
