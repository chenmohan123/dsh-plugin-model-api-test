import type { Dict } from '../../shared/types.ts'
import { list, State, text } from './state.ts'

export function messages(state: State) {
  const partial = new Map<number, string>()
  function block(part: Dict, index: number) {
    switch (part.type) {
      case 'text':
      case 'text_delta':
        state.write('text', text(part.text))
        break
      case 'thinking':
      case 'thinking_delta':
        state.write('reasoning', text(part.thinking))
        break
      case 'tool_use':
      case 'server_tool_use':
        state.tools.set(index, part)
        break
      case 'input_json_delta':
        partial.set(index, (partial.get(index) ?? '') + text(part.partial_json))
        break
    }
  }

  return (frame: Dict, event: string) => {
    const index = frame.index ?? 0
    switch (event) {
      case 'content_block_start':
        block(frame.content_block, index)
        break
      case 'content_block_delta':
        block(frame.delta, index)
        break
      case 'content_block_stop': {
        const tool = state.tools.get(index)
        const raw = partial.get(index)
        if (tool && raw) {
          try {
            tool.input = JSON.parse(raw)
          } catch {
            tool.input = raw
          } // Keep invalid model-supplied arguments inspectable.
        }
        partial.delete(index)
        break
      }
      case 'message_delta':
        state.finish(frame.delta?.stop_reason)
        break
      case 'message_stop':
        state.ended = true
        break
      case 'message_start':
      case 'message':
      case '': {
        const message = frame.message ?? frame
        if (message !== frame) state.metadata(message)
        list(message.content).forEach(block)
        state.finish(message.stop_reason)
        if (event !== 'message_start' && message.stop_reason) state.ended = true
        break
      }
    }
  }
}
