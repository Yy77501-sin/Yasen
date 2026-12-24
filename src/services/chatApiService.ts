import type { ChatRolePreset, GeminiModelId } from '../types/app';

export interface ChatTurnInput {
  sender: 'user' | 'model';
  text: string;
}

export interface StreamChatParams {
  message: string;
  history: ChatTurnInput[];
  model: GeminiModelId;
  rolePreset: ChatRolePreset;
  onChunk: (chunk: string) => void;
  signal?: AbortSignal;
}

export async function streamGeminiChat(params: StreamChatParams): Promise<string> {
  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      model: params.model,
      rolePreset: params.rolePreset,
    }),
    signal: params.signal,
  });

  if (!response.ok) {
    let errorMessage = `تعذر الاتصال بالمساعد الذكي (HTTP ${response.status}).`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) errorMessage = payload.error;
    } catch {
      // ignore non-json body
    }
    throw new Error(errorMessage);
  }

  if (!response.body) {
    throw new Error('لم يرسل الخادم تدفق بيانات صالحاً.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullText = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop() ?? '';

    for (const rawEvent of events) {
      const line = rawEvent
        .split('\n')
        .find((l) => l.startsWith('data: '));
      if (!line) continue;

      const jsonStr = line.slice(6).trim();
      if (!jsonStr) continue;

      let parsed: { chunk?: string; done?: boolean; error?: string };
      try {
        parsed = JSON.parse(jsonStr) as { chunk?: string; done?: boolean; error?: string };
      } catch {
        continue;
      }

      if (parsed.error) {
        throw new Error(parsed.error);
      }

      if (parsed.chunk) {
        fullText += parsed.chunk;
        params.onChunk(parsed.chunk);
      }
    }
  }

  return fullText.trim();
}
