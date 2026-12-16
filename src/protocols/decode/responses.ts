import type { Dict } from '../../shared/types.ts'
import { list, State, text } from './state.ts'

export function responses(state: State) {
  // The same text may be present in deltas, part.done, item.done and completed.
  const seen = new Set<string>()
  function part(index: number, position: number, data: Dict, delta = false) {
    const reasoning = data.type === 'summary_text' || data.type === 'reasoning_text'
    const type = reasoning ? 'reasoning' : 'text'
    const key = `${type}/${index}/${position}`
    if (data.type === 'refusal') state.result.status = 'refused'
    const value = text(data.refusal ?? data.text)
    if (!value || (!delta && seen.has(key))) return
    state.write(type, value)
    seen.add(key)
  }

  function item(data: Dict, index: number) {
    if (data.type === 'message') list(data.content).forEach((p, i) => part(index, i, p))
    else if (data.type === 'reasoning') {
      list(data.summary ?? data.content).forEach((p, i) => part(index, i, p))
    } else if (text(data.type).endsWith('_call')) state.tools.set(index, data)
  }

  return (frame: Dict, event: string) => {
    const index = frame.output_index ?? 0
    const position = frame.content_index ?? frame.summary_index ?? 0
    const response = frame.response ?? frame
    if (response !== frame) state.metadata(response)
    switch (event) {
      case 'response.output_text.delta':
      case 'response.output_text.done':
      case 'response.refusal.delta':
      case 'response.refusal.done':
      case 'response.reasoning_summary_text.delta':
      case 'response.reasoning_summary_text.done':
      case 'response.reasoning_text.delta':
      case 'response.reasoning_text.done': {
        const type = event.split('.')[1].replace('reasoning_summary_text', 'summary_text')
        part(
          index,
          position,
          { type, text: frame.delta ?? frame.text ?? frame.refusal },
          event.endsWith('.delta'),
        )
        break
      }
      case 'response.content_part.done':
      case 'response.reasoning_summary_part.done':
        part(index, position, frame.part)
        break
      case 'response.output_item.added':
      case 'response.output_item.done':
        item(frame.item, index)
        break
      case 'response.function_call_arguments.delta':
      case 'response.function_call_arguments.done': {
        const tool = state.tools.get(index) ?? { type: 'function_call', id: frame.item_id }
        tool.arguments = frame.arguments ?? text(tool.arguments) + text(frame.delta)
        if (frame.name) tool.name = frame.name
        state.tools.set(index, tool)
        break
      }
      case 'response.completed':
      case 'response.incomplete':
      case 'response.failed':
      case 'response.cancelled':
      case 'response':
      case '': {
        const status = event.split('.')[1] ?? response.status
        if (state.result.streamed && !['completed', 'incomplete', 'failed', 'cancelled'].includes(status)) break
        // Terminal output is the authoritative snapshot. A compatible gateway
        // can omit some deltas, or omit output entirely after streaming it.
        let answer = '',
          summary = ''
        for (const [i, entry] of list(response.output).entries()) {
          if (entry.type === 'message') {
            for (const content of list(entry.content)) {
              if (content.type === 'refusal') state.result.status = 'refused'
              answer += text(content.refusal ?? content.text)
            }
          } else if (entry.type === 'reasoning') {
            for (const content of list(entry.summary ?? entry.content)) summary += text(content.text)
          } else item(entry, i)
        }
        state.write('reasoning', summary, !!state.result.reasoning)
        state.write('text', answer || text(response.output_text), !!state.result.text)
        state.finish(status)
        if (status === 'incomplete') state.finish(response.incomplete_details?.reason)
        state.ended = true
        break
      }
    }
  }
}
