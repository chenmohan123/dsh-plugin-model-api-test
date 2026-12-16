import type { Dict, ModelInfo } from '../shared/types.ts'

function text(value: unknown) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function limit(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function supported(value: unknown) {
  if (value && typeof value === 'object' && 'supported' in value) value = value.supported
  return typeof value === 'boolean' ? value : undefined
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => !!text(v)) : []
}

function efforts(model: Dict) {
  const explicit = strings(model.reasoning_efforts ?? model.supported_reasoning_efforts ?? model.efforts)
  if (explicit.length) return [...new Set(explicit)]
  const effort = model.capabilities?.effort
  if (!effort || supported(effort) === false) return
  const names = Object.keys(effort).filter((key) => key !== 'supported' && supported(effort[key]))
  return names.length ? names : undefined
}

function price(model: Dict) {
  if (text(model.price)) return text(model.price)
  const lines: string[] = []
  if (Array.isArray(model.prices)) {
    for (const tier of model.prices) {
      if (!Array.isArray(tier?.prices)) continue
      const rates: string[] = []
      for (const item of tier.prices) {
        if (!text(item?.price) && !Number.isFinite(item?.price)) continue
        rates.push(
          [text(item.price_name) ?? text(item.type), String(item.price), text(item.price_unit)]
            .filter(Boolean)
            .join(' '),
        )
      }
      if (rates.length) lines.push([text(tier.range_name), rates.join(' · ')].filter(Boolean).join(' '))
    }
  } else if (model.pricing && typeof model.pricing === 'object') {
    const rates = model.pricing
    for (const key of ['prompt', 'completion', 'input', 'output']) {
      if (text(rates[key]) || Number.isFinite(rates[key])) lines.push(`${key} ${rates[key]}`)
    }
    if (lines.length && text(rates.unit)) lines.push(rates.unit)
  }
  return lines.length ? lines.join(' · ') : undefined
}

/** Only expose fields the provider advertised. Model names are not evidence of capabilities. */
export function modelInfo(row: Dict | null): ModelInfo | undefined {
  if (!row || typeof row !== 'object') return
  const id = text(row.id) ?? text(row.model)
  if (!id) return
  const caps = row.capabilities
  const features = new Set([...strings(caps), ...strings(row.features), ...strings(row.supported_parameters)])
  const modalities = strings(
    row.inference_metadata?.request_modality ?? row.architecture?.input_modalities ?? row.input_modalities,
  )
  const limits = row.model_info ?? row
  return {
    id,
    source: 'api',
    name: text(row.display_name) ?? text(row.name),
    provider: text(row.provider) ?? text(row.owned_by),
    context: limit(limits.context_window ?? limits.context_length),
    maxInput: limit(limits.max_input_tokens),
    maxOutput: limit(
      limits.max_output_tokens ??
        limits.max_completion_tokens ??
        limits.max_tokens ??
        row.top_provider?.max_completion_tokens,
    ),
    vision:
      supported(caps?.image_input ?? caps?.vision ?? row.vision ?? row.supports_vision) ??
      (features.has('VU') || modalities.some((m) => m.toLowerCase() === 'image') || undefined),
    tools:
      supported(caps?.tools ?? caps?.tool_use ?? row.tools ?? row.supports_function_calling) ??
      (features.has('tools') || features.has('function-calling') || undefined),
    structured:
      supported(caps?.structured_outputs ?? row.structured ?? row.supports_response_schema) ??
      (features.has('structured-outputs') ||
        features.has('structured_outputs') ||
        features.has('response_format') ||
        undefined),
    thinking:
      supported(caps?.thinking ?? caps?.reasoning ?? row.thinking ?? row.supports_reasoning) ??
      (features.has('Reasoning') || features.has('reasoning') || features.has('reasoning_effort') || undefined),
    efforts: efforts(row),
    price: price(row),
  }
}
