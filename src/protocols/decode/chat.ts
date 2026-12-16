import type { Dict } from '../../shared/types.ts'
import { failure, list, State, text } from './state.ts'

function tools(state: State, message: Dict, replace: boolean) {
  const calls = list(message.tool_calls)
  if (message.function_call) calls.push({ type: 'function', function: message.function_call })
  for (const [position, call] of calls.entries()) {
    const index = call.index ?? position
    const prev = state.tools.get(index)
    if (!prev || replace || !call.function) {
      state.tools.set(index, call)
      continue
    }
    const fn = { ...prev.function, ...call.function }
    if (!fn.name && prev.function?.name) fn.name = prev.function.name
    if (typeof call.function.arguments === 'string') {
      fn.arguments = text(prev.function?.arguments) + call.function.arguments
    }
    const merged: Dict = { ...prev, ...call, function: fn }
    if (!merged.id && prev.id) merged.id = prev.id
    state.tools.set(index, merged)
  }
}

// DashScope message-format replies share the Chat choice shape. Plain-text
// DashScope uses output.text and output.finish_reason on the envelope itself.
export function chat(state: State, frame: Dict, incremental: boolean) {
  const dash = state.protocol === 'dashscope'
  if (dash && frame.code && frame.code !== '200') throw failure(frame)
  const output = dash ? frame.output : frame
  if (!output) return
  const choice = list(output.choices).find((c) => c.index == null || c.index === 0)
  const message = choice?.delta ?? choice?.message ?? output
  const replace = dash && !incremental && !!state.result.streamed
  const content = message.content ?? choice?.text ?? output.text
  const parts = list(content)
  const refusal = text(message.refusal) || parts.map((p) => text(p.refusal)).join('')
  if (refusal) state.result.status = 'refused'
  state.write(
    'reasoning',
    text(message.reasoning_content ?? message.reasoning) ||
      parts.map((p) => text(p.reasoning_content)).join(''),
    replace,
  )
  state.write('text', text(content) || parts.map((p) => text(p.text)).join('') || refusal, replace)
  tools(state, message, replace)
  state.finish(choice?.finish_reason ?? output.finish_reason)
  // Continue past finish_reason for trailing usage or in-band errors.
  if (state.result.finish) state.ended = true
}
