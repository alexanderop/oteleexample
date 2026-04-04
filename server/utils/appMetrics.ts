let _instruments: ReturnType<typeof createInstruments> | null = null

function createInstruments() {
  const meter = getOtelMeter()
  return {
    pokeapiCallCount: meter.createCounter('pokeapi.request.count', {
      description: 'Number of requests to PokeAPI',
    }),
    pokeapiDuration: meter.createHistogram('pokeapi.request.duration', {
      description: 'PokeAPI response latency',
      unit: 's',
    }),
    favoritesChanged: meter.createUpDownCounter('app.favorites.count', {
      description: 'Change in favorites count (+1 on create, -1 on delete)',
    }),
    otelProxyErrors: meter.createCounter('otel.proxy.export.errors', {
      description: 'OTLP proxy export failures',
    }),
    teamMemberCount: meter.createUpDownCounter('team.member.count', {
      description: 'Change in team member count (+1 on add, -1 on remove)',
    }),
    teamCoverageScore: meter.createHistogram('team.type_coverage.score', {
      description: 'Team type coverage score (0.0–1.0)',
    }),
    teamMutationErrors: meter.createCounter('team.mutation.errors', {
      description: 'Failed team mutations',
    }),
  }
}

export function getAppMetrics() {
  if (!_instruments)
    _instruments = createInstruments()
  return _instruments
}
