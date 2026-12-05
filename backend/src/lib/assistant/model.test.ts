import { describe, it, expect, vi } from 'vitest'
import { AnthropicChatModel } from './model'

function fakeClient(res: object) {
  const create = vi.fn(async () => ({ usage: { input_tokens: 10, output_tokens: 5 }, ...res }))
  return { client: { messages: { create } } as never, create }
}
const req = { system: 'sys', messages: [{ role: 'user' as const, content: 'חוף בכנרת' }], tools: [] }

describe('AnthropicChatModel', () => {
  it('returns text, tool calls and the raw content to send back', async () => {
    const content = [
      { type: 'thinking', thinking: '', signature: 's' },
      { type: 'text', text: 'מחפש' },
      { type: 'tool_use', id: 't1', name: 'search_places', input: { query: 'חוף' } },
    ]
    const { client, create } = fakeClient({ stop_reason: 'tool_use', content })
    const turn = await new AnthropicChatModel('claude-haiku-5-5', client).complete(req, { timeoutMs: 1000 })
    expect(turn).toEqual({
      text: 'מחפש',
      toolCalls: [{ id: 't1', name: 'search_places', input: { query: 'חוף' } }],
      content,
      usage: { inputTokens: 10, outputTokens: 5 },
    })
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-haiku-5-5', system: 'sys', output_config: { effort: 'low' }, tool_choice: { type: 'auto' } }),
      { timeout: 1000 },
    )
  })

  it('a refusal gives no text and no tools, so the agent uses its fallback reply', async () => {
    const { client } = fakeClient({ stop_reason: 'refusal', content: [{ type: 'text', text: 'partial' }] })
    const turn = await new AnthropicChatModel('m', client).complete(req, { timeoutMs: 1000 })
    expect(turn).toMatchObject({ text: null, toolCalls: [], content: [] })
  })

  it('does not run tool calls cut off by max_tokens', async () => {
    const content = [{ type: 'tool_use', id: 't1', name: 'add_to_route', input: {} }]
    const { client } = fakeClient({ stop_reason: 'max_tokens', content })
    const turn = await new AnthropicChatModel('m', client).complete(req, { timeoutMs: 1000 })
    expect(turn.toolCalls).toEqual([])
  })
})
