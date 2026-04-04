import type { Attributes } from '@opentelemetry/api'
import { context } from '@opentelemetry/api'
import { logs, SeverityNumber } from '@opentelemetry/api-logs'

export function getOtelLogger(name = 'nitro-server') {
  return logs.getLogger(name)
}

export function logInfo(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.INFO,
    severityText: 'INFO',
    body,
    attributes,
  })
}

export function logError(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.ERROR,
    severityText: 'ERROR',
    body,
    attributes,
  })
}

export function logWarn(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.WARN,
    severityText: 'WARN',
    body,
    attributes,
  })
}

export function logDebug(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.DEBUG,
    severityText: 'DEBUG',
    body,
    attributes,
  })
}
