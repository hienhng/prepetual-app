import type { Response } from "express";
import type { CreateChatEvent } from "../shared/create-chat.js";

export function createChatEventStream(res: Response) {
  const controller = new AbortController();
  res.once("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  function send(event: CreateChatEvent) {
    if (res.destroyed || res.writableEnded) return;
    if (!res.headersSent) {
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
    }
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  let preview = "";
  return {
    signal: controller.signal,
    onPreview(content: string) {
      if (!content.startsWith(preview)) {
        send({ type: "reset" });
        preview = "";
      }
      if (content !== preview) send({ type: "delta", content: content.slice(preview.length) });
      preview = content;
    },
    finish(event: Extract<CreateChatEvent, { type: "complete" | "error" }>) {
      send(event);
      if (!res.destroyed) res.end();
    },
  };
}
