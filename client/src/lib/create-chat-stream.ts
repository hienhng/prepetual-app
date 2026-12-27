import type { CreateChatEvent, CreateChatReply } from "@shared/create-chat";

export async function readCreateChatReplyStream(
  response: Response,
  onPreview: (content: string) => void,
): Promise<CreateChatReply> {
  if (!response.headers.get("content-type")?.startsWith("text/event-stream")) return response.json();

  const reader = response.body?.getReader();
  if (!reader) throw new Error("Prepal AI's reply could not be read. Please try again.");
  const decoder = new TextDecoder();
  let buffer = "";
  let preview = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : lines.pop() ?? "";

      for (const line of lines) {
        if (!line.startsWith("data: ")) continue;
        const event: CreateChatEvent = JSON.parse(line.slice(6));
        switch (event.type) {
          case "delta":
            preview += event.content;
            onPreview(preview);
            break;
          case "reset":
            preview = "";
            onPreview(preview);
            break;
          case "complete": return event.reply;
          case "error": throw new Error(event.message);
        }
      }

      if (done) throw new Error("Prepal AI's reply was interrupted. Please try again.");
    }
  } finally {
    void reader.cancel().catch(() => {});
  }
}
