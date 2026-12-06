export function stripLeadingModelReasoning(content: string): string {
  const text = content.trim();
  if (!text.startsWith("<think>")) return text;
  const end = text.indexOf("</think>");
  return end < 0 ? "" : text.slice(end + "</think>".length).trim();
}

/** Provider reasoning is not a transcription and must never become evidence. */
export function normalizeVisionTextResponse(content: string): string {
  const text = stripLeadingModelReasoning(content);
  const fenced = text.match(/^```(?:text|markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return (fenced?.[1] ?? text).trim();
}
