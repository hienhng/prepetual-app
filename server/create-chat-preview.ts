import { stripLeadingModelReasoning } from "./vision-text.js";

// The prompt puts the reply type and content first. Only decode complete JSON
// string characters from that field, including complete escape sequences.
const replyPrefix = /^(?:```(?:json)?\s+)?\{\s*"type"\s*:\s*"reply"\s*,\s*"content"\s*:\s*"((?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-f]{4}))*)/i;
const hiddenTags = ["<think>", "</think>", "<answer-checks>", "</answer-checks>"];

export function readCreateChatPreview(snapshot: string): string {
  const field = replyPrefix.exec(stripLeadingModelReasoning(snapshot))?.[1];
  if (!field) return "";

  const decoded = (JSON.parse(`"${field}"`) as string).trimStart();
  const content = decoded.startsWith("<think>") ? stripLeadingModelReasoning(decoded) : decoded;
  const hidden = /\\?<\\?\/?(?:think|answer-checks)\\?>/i.exec(content);
  if (hidden) return content.slice(0, hidden.index);

  // Hold back a possible marker split across chunks and a split surrogate pair.
  const bracket = content.lastIndexOf("<");
  if (bracket >= 0) {
    const suffix = content.slice(bracket).replace(/\\/g, "").toLowerCase();
    if (hiddenTags.some(tag => tag.startsWith(suffix))) {
      return content.slice(0, bracket).replace(/\\$/, "");
    }
  }
  return content.replace(/[\\\uD800-\uDBFF]$/, "");
}
