import { isCreateChatImage, MAX_CREATE_CHAT_FILE_NAME_CHARS } from "@shared/create-chat";
import { MAX_SOURCE_TEXT_CHARS } from "@shared/schema";

const fileTypes: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  txt: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export const CHAT_ATTACHMENT_ACCEPT = Object.keys(fileTypes).map(extension => `.${extension}`).join(",");
export const CHAT_ATTACHMENT_MAX_FILE_MB = 4;
export const CHAT_ATTACHMENT_MAX_IMAGE_MB = 20;

export type ChatAttachmentInfo = { name: string; mimeType: string; kind?: "notes" | "youtube" };
export type ChatAttachment = ChatAttachmentInfo & { text?: string; image?: string; documentImages?: string[]; previewImage?: string };

export function isPastedYouTubeLink(value: string) {
  return /^(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube\.com|(?:www\.)?(?:youtu\.be|youtube-nocookie\.com))\/\S+$/i.test(value);
}

export async function prepareChatYouTubeAttachment(url: string, signal: AbortSignal): Promise<ChatAttachment> {
  const response = await fetch("/api/youtube-transcript", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ url }),
    signal,
  });
  const data: { text?: string; message?: string } | null = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.message || "");
  const text = data?.text?.trim().slice(0, MAX_SOURCE_TEXT_CHARS);
  if (!text) throw new Error("");
  return { name: url, mimeType: "text/plain", kind: "youtube", text };
}

export function getChatAttachmentType(file: File) {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1].toLowerCase();
  if (extension && Object.hasOwn(fileTypes, extension)) return fileTypes[extension];
  if (Object.values(fileTypes).includes(file.type)) return file.type;
  return undefined;
}

async function prepareImage(file: File, signal: AbortSignal) {
  const bitmap = await createImageBitmap(file);
  try {
    signal.throwIfAborted();
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Image rendering unavailable");

    for (const [maxDimension, quality] of [[2048, 0.9], [1600, 0.8], [1200, 0.7]]) {
      const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const image = canvas.toDataURL("image/jpeg", quality);
      if (isCreateChatImage(image)) return image;
    }
    throw new Error("Image is too large");
  } finally {
    bitmap.close();
  }
}

export async function prepareChatAttachment(file: File, mimeType: string, signal: AbortSignal): Promise<ChatAttachment> {
  const name = file.name.slice(0, MAX_CREATE_CHAT_FILE_NAME_CHARS).trim() || "attachment";
  if (mimeType.startsWith("image/")) return { name, mimeType, image: await prepareImage(file, signal) };

  let text: string;
  if (mimeType.startsWith("text/")) {
    text = await file.text();
  } else {
    const form = new FormData();
    form.append("file", new Blob([file], { type: mimeType }), file.name);
    const response = await fetch("/api/extract-text", { method: "POST", body: form, credentials: "include", signal });
    if (!response.ok) throw new Error("Document extraction failed");
    ({ text } = await response.json());
  }

  text = text.trim().slice(0, MAX_SOURCE_TEXT_CHARS);
  if (!text) throw new Error("File has no readable text");
  return { name, mimeType, text };
}

export function getChatAttachmentText(attachments: ChatAttachment[], maxChars: number) {
  const sources = attachments.flatMap(({ name, kind, text }) => {
    if (!text?.trim()) return [];
    const heading = kind === "youtube" ? `YouTube transcript: ${name}` : kind === "notes" ? "Pasted notes" : `File: ${name}`;
    return [`${heading}\n${text}`];
  });
  if (!sources.length) return undefined;
  const joined = sources.join("\n\n");
  if (joined.length <= maxChars) return joined;
  const limit = Math.floor((maxChars - 2 * (sources.length - 1)) / sources.length);
  return sources.map(source => source.slice(0, limit)).join("\n\n");
}

export function getChatAttachmentImages(attachments: ChatAttachment[]) {
  return attachments.flatMap(({ image, documentImages }) => [...(image ? [image] : []), ...(documentImages ?? [])]);
}
