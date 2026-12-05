// Chat model interface + Anthropic implementation (Messages API with tools).
// Kept behind an interface so models can be compared with scripts/assistant-eval.ts and faked in tests.

import type Anthropic from "@anthropic-ai/sdk";
import { getAnthropic } from "@/lib/trip-agents/llm";

export type ChatMessage = Anthropic.MessageParam;
export type ToolDefinition = Anthropic.Tool;

export interface ToolCall {
  id: string;
  name: string;
  /** Tool input as parsed by the SDK — untrusted, validate before use. */
  input: unknown;
}

export interface ModelTurn {
  text: string | null;
  toolCalls: ToolCall[];
  /**
   * The model's full content for this turn, to append as the assistant message before the tool
   * results. Keeps tool_use and thinking blocks exactly as returned, which the API requires.
   */
  content: Anthropic.ContentBlockParam[];
  usage?: { inputTokens: number; outputTokens: number };
}

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
}

export interface ChatModel {
  readonly name: string;
  complete(req: ChatRequest, opts: { timeoutMs: number }): Promise<ModelTurn>;
}

/** Fast and cheap, like the trip agents. Override with ASSISTANT_MODEL. */
export const DEFAULT_ASSISTANT_MODEL = "claude-haiku-5-5";

type Effort = "low" | "medium" | "high" | "max";
const EFFORTS: readonly Effort[] = ["low", "medium", "high", "max"];

/** Chat replies should be quick, so "low" unless ASSISTANT_EFFORT says otherwise. */
function assistantEffort(): Effort {
  const e = process.env.ASSISTANT_EFFORT?.trim().toLowerCase() as Effort | undefined;
  return e && EFFORTS.includes(e) ? e : "low";
}

export class AnthropicChatModel implements ChatModel {
  constructor(
    readonly name: string = process.env.ASSISTANT_MODEL || DEFAULT_ASSISTANT_MODEL,
    private readonly client?: Pick<Anthropic, "messages">,
  ) {}

  async complete(req: ChatRequest, opts: { timeoutMs: number }): Promise<ModelTurn> {
    const client = this.client ?? getAnthropic();
    const res = await client.messages.create(
      {
        model: this.name,
        // Room for adaptive thinking plus a short reply / tool calls.
        max_tokens: 4096,
        output_config: { effort: assistantEffort() },
        system: req.system,
        tools: req.tools,
        tool_choice: { type: "auto" },
        messages: req.messages,
      },
      { timeout: opts.timeoutMs },
    );
    const usage = { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };

    // A refusal ends the turn with no usable content; the agent then answers with its fallback reply.
    if (res.stop_reason === "refusal") {
      console.warn("[assistant] model refused the request");
      return { text: null, toolCalls: [], content: [], usage };
    }

    const text = res.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    // At max_tokens a tool call may be cut off, so don't run any.
    const toolCalls = res.stop_reason === "max_tokens"
      ? []
      : res.content
          .filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
          .map((b) => ({ id: b.id, name: b.name, input: b.input }));

    return { text: text || null, toolCalls, content: res.content as Anthropic.ContentBlockParam[], usage };
  }
}
