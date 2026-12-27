import { isCreateChatImage, MAX_CREATE_CHAT_ATTACHMENTS, MAX_CREATE_CHAT_FILE_NAME_CHARS, MAX_CREATE_CHAT_IMAGES, splitCreateChatAnswer, type ChatQuizDefaults, type ChatQuizPlan, type CreateChatAnswer, type CreateChatLecture, type CreateChatReply, type CreateChatRequest } from "@shared/create-chat";
import { getPendingImportQuestions } from "@shared/import-review";
import { MAX_CHAT_HISTORY_CHARS, MAX_CREATE_CHAT_MATERIAL_CHARS, prepareChatHistory } from "@shared/quiz-chat";
import { MAX_SOURCE_TEXT_CHARS, type GenerateQuizRequest, type Quiz } from "@shared/schema";
import { getChatAttachmentImages, getChatAttachmentText, type ChatAttachment, type ChatAttachmentInfo } from "./create-chat-attachments";
import { readCreateChatReplyStream } from "./create-chat-stream";
import { generateQuizStream, QuizGenerationInterrupted, resumeQuizGeneration, type PausedGeneration } from "./quiz-generation-stream";
import { advanceQuizGenerationProgress } from "./quiz-generation-progress";
import { apiRequest, queryClient } from "./queryClient";

type ChatSource = Pick<GenerateQuizRequest, "materialText" | "sourceImageUrl" | "documentImages" | "isImageOnly" | "outputLanguage">;
type QuizSummary = { id: string; title: string; questionCount: number; pendingReview?: number };

export type ChatResponse =
  | { type: "queued" | "replying" | "importing" | "interrupted" | "missingSource" }
  | CreateChatAnswer
  | CreateChatLecture
  | { type: "generating"; progress: number; message: string }
  | { type: "quiz"; quiz: QuizSummary; prompt: string }
  | { type: "paused" | "resuming"; draft: PausedGeneration; prompt: string; error?: string }
  | { type: "error"; message: string; plan?: ChatQuizPlan };

export type ChatTurn = { message: string; response: ChatResponse; attachments?: ChatAttachmentInfo[]; action?: "import" };
export type CreateChatSettings = ChatQuizDefaults & {
  outputLanguage?: string;
};
export type CreateChat = {
  turns: ChatTurn[];
  hasSources: boolean;
  source: ChatSource | null;
  attachmentSources?: Record<number, ChatAttachment[]>;
  settings?: CreateChatSettings;
  updatedAt?: number;
  regeneratingTurn?: number;
  replyPreview?: string;
};

type ChatKey = readonly ["create-chat", string, string];
type SavedChat = Omit<CreateChat, "source" | "attachmentSources" | "regeneratingTurn" | "replyPreview"> & { savedAt?: number };
export const createChatKey = (userId: string, id: string): ChatKey => ["create-chat", userId, id];
export const createChatHistoryKey = (userId: string) => ["create-chat-history", userId] as const;
const storageKey = (key: ChatKey) => JSON.stringify(key);

function saveCreateChat(key: ChatKey, chat: CreateChat, persist = true) {
  queryClient.setQueryData(key, chat);
  if (!persist) return;
  const { source, attachmentSources, regeneratingTurn, replyPreview, ...transcript } = chat;
  const name = storageKey(key);
  const snapshot = JSON.stringify({ ...transcript, savedAt: Date.now() });
  try {
    localStorage.setItem(name, snapshot);
  } catch {
    // The open tab can still use its session snapshot if browser storage is full.
  }
  try {
    sessionStorage.setItem(name, snapshot);
  } catch {
    // A stale snapshot could restart a submitted turn after a reload.
    try { sessionStorage.removeItem(name); } catch { /* Storage is unavailable. */ }
  }
}

function saveAttachmentSource(key: ChatKey, index: number, attachments: ChatAttachment[]) {
  try {
    sessionStorage.setItem(`${storageKey(key)}:attachments:${index}`, JSON.stringify(attachments));
  } catch { /* The attachment contents are still available in the query cache. */ }
  return attachments.map(({ name, mimeType, kind }) => ({ name, mimeType, kind }));
}

export function startCreateChat(userId: string, message: string, source: ChatSource, settings?: CreateChatSettings, attachments?: ChatAttachment[], action?: "import") {
  const id = crypto.randomUUID();
  const key = createChatKey(userId, id);
  const hasSources = Boolean(source.materialText || source.sourceImageUrl || source.documentImages?.length);
  saveCreateChat(key, {
    turns: [{ message, action, response: { type: "queued" }, attachments: attachments?.length ? saveAttachmentSource(key, 0, attachments) : undefined }],
    hasSources,
    source,
    attachmentSources: attachments?.length ? { 0: attachments } : undefined,
    settings: { outputLanguage: source.outputLanguage, ...settings },
    updatedAt: Date.now(),
  }, false);
  try {
    sessionStorage.setItem(`${storageKey(key)}:source`, JSON.stringify(source));
  } catch {
    // Large attachments remain available in the current tab's query cache.
  }
  void respondInCreateChat(key);
  void queryClient.invalidateQueries({ queryKey: createChatHistoryKey(userId) });
  return `/chat/${id}`;
}

function readSavedChat(storage: "localStorage" | "sessionStorage", name: string): SavedChat | null {
  try {
    const saved = JSON.parse(window[storage].getItem(name) || "null") as SavedChat | null;
    return Array.isArray(saved?.turns) && typeof saved.turns[0]?.message === "string" ? saved : null;
  } catch {
    return null;
  }
}

function normalizeCreateChatAnswer(answer: CreateChatAnswer): CreateChatAnswer {
  const { content, verificationSummary } = splitCreateChatAnswer(answer.content);
  return { ...answer, content, verificationSummary: answer.verificationSummary ?? verificationSummary };
}

function formatLectureHistory(lecture: CreateChatLecture) {
  const title = `Lecture: ${lecture.title}`;
  const headings = lecture.slides.map((slide, index) => `Slide ${index + 1}: ${slide.title}`);
  const overhead = title.length + headings.join("\n").length + lecture.slides.length * 3;
  const bodyLimit = Math.floor((MAX_CHAT_HISTORY_CHARS - overhead) / lecture.slides.length);
  return [title, ...lecture.slides.map((slide, index) => `${headings[index]}\n${slide.content.slice(0, bodyLimit)}`)].join("\n\n");
}

export function readCreateChat(key: ChatKey): CreateChat | null {
  const name = storageKey(key);
  const session = readSavedChat("sessionStorage", name);
  const local = readSavedChat("localStorage", name);
  const fromSession = session && (!local || (session.savedAt ?? 0) >= (local.savedAt ?? 0));
  const saved = fromSession ? session : local;
  if (!saved) return null;

  let source: ChatSource | null = null;
  try {
    source = JSON.parse(sessionStorage.getItem(`${name}:source`) || "null") as ChatSource | null;
  } catch { /* The transcript can still be restored without its attachments. */ }
  const attachmentSources: Record<number, ChatAttachment[]> = {};
  saved.turns.forEach((turn, index) => {
    if (!turn.attachments?.length) return;
    try {
      const attachments = JSON.parse(sessionStorage.getItem(`${name}:attachments:${index}`) || "null") as ChatAttachment[] | null;
      if (attachments) attachmentSources[index] = attachments;
    } catch { /* The transcript still has the attachment names. */ }
  });

  const settings: CreateChatSettings = saved.settings ?? { outputLanguage: source?.outputLanguage };
  const { questionCount, difficulty, questionTypes, outputLanguage } = settings;
  return {
    hasSources: saved.hasSources,
    settings: { questionCount, difficulty, questionTypes, outputLanguage },
    updatedAt: saved.updatedAt,
    source,
    attachmentSources,
    turns: saved.turns.map(turn => {
      switch (turn.response.type) {
        case "reply": return { ...turn, response: normalizeCreateChatAnswer(turn.response) };
        case "queued":
        case "replying":
          return { ...turn, response: fromSession ? { type: "queued" } : { type: "error", message: "" } };
        case "generating":
        case "importing": return { ...turn, response: { type: "interrupted" } };
        case "resuming": return { ...turn, response: { ...turn.response, type: "paused" } };
        default: return turn;
      }
    }),
  };
}

export function listCreateChats(userId: string) {
  const chats = new Map<string, { id: string; title: string; updatedAt: number }>();
  const remember = (id: string, chat: CreateChat | SavedChat | null | undefined) => {
    const firstTurn = chat?.turns[0];
    const firstMessage = firstTurn?.message || firstTurn?.attachments?.[0]?.name;
    const updatedAt = chat?.updatedAt ?? 0;
    if (firstMessage && updatedAt >= (chats.get(id)?.updatedAt ?? 0)) {
      chats.set(id, { id, title: firstMessage.replace(/\s+/g, " ").slice(0, 120), updatedAt });
    }
  };
  const prefix = JSON.stringify(["create-chat", userId]).slice(0, -1) + ",";
  for (const storage of ["localStorage", "sessionStorage"] as const) {
    try {
      for (const name of Object.keys(window[storage])) {
        if (!name.startsWith(prefix) || !name.endsWith("]")) continue;
        const [, , id] = JSON.parse(name);
        if (typeof id === "string") remember(id, readSavedChat(storage, name));
      }
    } catch { /* History is still available from the query cache if storage is blocked. */ }
  }
  for (const [key, chat] of queryClient.getQueriesData<CreateChat>({ queryKey: ["create-chat", userId] })) {
    if (typeof key[2] === "string") remember(key[2], chat);
  }
  return [...chats.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function updateCreateChatSettings(key: ChatKey, settings: CreateChatSettings) {
  const chat = queryClient.getQueryData<CreateChat>(key);
  if (chat) saveCreateChat(key, { ...chat, settings: { ...chat.settings, ...settings } });
}

function updateResponse(key: ChatKey, index: number, response: ChatResponse, persist = true) {
  const chat = queryClient.getQueryData<CreateChat>(key) ?? readCreateChat(key);
  if (!chat?.turns[index]) return;
  const turns = chat.turns.map((turn, i) => i === index ? { ...turn, response } : turn);
  saveCreateChat(key, { ...chat, turns, replyPreview: undefined }, persist);
}

function updateReplyPreview(key: ChatKey, content: string) {
  const chat = queryClient.getQueryData<CreateChat>(key);
  if (chat) saveCreateChat(key, { ...chat, replyPreview: content }, false);
}

function isWorking(chat: CreateChat) {
  return chat.regeneratingTurn !== undefined || chat.turns.some(({ response }) =>
    response.type === "replying" || response.type === "generating" || response.type === "importing" || response.type === "resuming",
  );
}

export function isCreateChatBusy(chat: CreateChat) {
  return chat.turns.at(-1)?.response.type === "queued" || isWorking(chat);
}

function getCreateChatSource(chat: CreateChat, index: number) {
  const sourceIndex = chat.turns.findLastIndex((turn, i) => i <= index && Boolean(turn.attachments?.length));
  const activeAttachments = chat.attachmentSources?.[sourceIndex];
  const attachedImages = activeAttachments ? getChatAttachmentImages(activeAttachments) : [];
  const sourceImages = sourceIndex >= 0 ? attachedImages :
    [chat.source?.sourceImageUrl, ...(chat.source?.documentImages ?? [])].filter((url): url is string => Boolean(url));
  const outputLanguage = chat.settings?.outputLanguage ?? chat.source?.outputLanguage ?? "auto";
  const materialText = activeAttachments && getChatAttachmentText(activeAttachments, MAX_SOURCE_TEXT_CHARS);
  const source: ChatSource | null = activeAttachments ? {
    materialText,
    documentImages: attachedImages,
    isImageOnly: !materialText && attachedImages.length > 0,
    outputLanguage,
  } : chat.source;
  return { sourceIndex, activeAttachments, sourceImages, source, outputLanguage };
}

async function requestCreateChatReply(key: ChatKey, chat: CreateChat, index: number, context: ReturnType<typeof getCreateChatSource>, replyOnly?: true): Promise<CreateChatReply> {
  const { sourceIndex, activeAttachments, sourceImages, source } = context;
  const { questionCount, difficulty, questionTypes } = chat.settings ?? {};
  const history = prepareChatHistory(chat.turns.slice(0, index).flatMap(({ message, response, attachments }) => {
    const content = attachments?.length ? JSON.stringify({ message, attachedFileNames: attachments.map(({ name }) => name) }) : message;
    const userMessage = { role: "user" as const, content };
    if (response.type === "reply") return [userMessage, { role: "assistant" as const, content: response.content }];
    if (response.type === "lecture") return [userMessage, { role: "assistant" as const, content: formatLectureHistory(response) }];
    if (response.type === "quiz") {
      return [userMessage, { role: "assistant" as const, content: `Created the quiz "${response.quiz.title}" with ${response.quiz.questionCount} questions. Quiz request: ${response.prompt}` }];
    }
    return [userMessage];
  }));
  const response = await apiRequest("POST", "/api/create-chat", {
    message: chat.turns[index].message,
    history,
    materialText: source?.materialText?.slice(0, MAX_SOURCE_TEXT_CHARS),
    materialExcerpt: sourceIndex < 0 ? chat.source?.materialText?.slice(0, MAX_CREATE_CHAT_MATERIAL_CHARS) :
      activeAttachments && getChatAttachmentText(activeAttachments, MAX_CREATE_CHAT_MATERIAL_CHARS),
    hasImages: sourceImages.length > 0,
    attachmentNames: chat.turns[sourceIndex]?.attachments?.slice(0, MAX_CREATE_CHAT_ATTACHMENTS)
      .map(({ name }) => name.trim().slice(0, MAX_CREATE_CHAT_FILE_NAME_CHARS))
      .filter(Boolean),
    images: sourceImages.filter(isCreateChatImage).slice(0, MAX_CREATE_CHAT_IMAGES),
    quizDefaults: replyOnly ? undefined : { questionCount, difficulty, questionTypes },
    replyOnly,
  } satisfies CreateChatRequest, { Accept: "text/event-stream" });
  return readCreateChatReplyStream(response, content => updateReplyPreview(key, content));
}

export async function regenerateCreateChatReply(key: ChatKey, index: number) {
  const chat = queryClient.getQueryData<CreateChat>(key);
  if (!chat || isCreateChatBusy(chat) || chat.turns[index]?.response.type !== "reply") return;
  const context = getCreateChatSource(chat, index);
  if (!context.activeAttachments && (context.sourceIndex >= 0 || (chat.hasSources && !chat.source))) {
    throw new Error("Chat source is unavailable");
  }

  saveCreateChat(key, { ...chat, regeneratingTurn: index }, false);
  try {
    const reply = await requestCreateChatReply(key, chat, index, context, true);
    if (reply.type !== "reply" || !reply.content.trim()) throw new Error("Prepal AI returned no answer");
    updateResponse(key, index, normalizeCreateChatAnswer(reply));
  } finally {
    const currentChat = queryClient.getQueryData<CreateChat>(key);
    if (currentChat) saveCreateChat(key, { ...currentChat, regeneratingTurn: undefined, replyPreview: undefined }, false);
  }
}

function recordQuiz(key: ChatKey, index: number, prompt: string, result: Awaited<ReturnType<typeof generateQuizStream>>) {
  if (result.type === "paused") {
    updateResponse(key, index, { ...result, prompt });
    return;
  }
  const { id, title, questions } = result.quiz;
  updateResponse(key, index, { type: "quiz", quiz: { id, title, questionCount: questions.length }, prompt });
  void queryClient.invalidateQueries({ queryKey: ["/api/quizzes"] });
}

export async function respondInCreateChat(key: ChatKey, message?: string, attachments?: ChatAttachment[], nextAction?: "import") {
  const chat = queryClient.getQueryData<CreateChat>(key);
  if (!chat || isWorking(chat)) return;
  const lastTurn = chat.turns.at(-1);
  if (!lastTurn) return;
  if (message !== undefined && lastTurn.response.type === "queued") return;
  if (message === undefined && lastTurn.response.type !== "queued" && lastTurn.response.type !== "error") return;

  const index = message === undefined ? chat.turns.length - 1 : chat.turns.length;
  const userMessage = message ?? lastTurn.message;
  const hasMessage = Boolean(userMessage.trim());
  const action = message === undefined ? lastTurn.action : nextAction;
  const attachmentInfo = message === undefined ? lastTurn.attachments
    : attachments?.length ? saveAttachmentSource(key, index, attachments) : undefined;
  const attachmentSources = attachments?.length ? { ...chat.attachmentSources, [index]: attachments } : chat.attachmentSources;
  const turn: ChatTurn = { message: userMessage, action, response: { type: "replying" }, attachments: attachmentInfo };
  const turns = [...chat.turns.slice(0, index), turn];
  const nextChat = { ...chat, turns, attachmentSources, updatedAt: message === undefined ? chat.updatedAt : Date.now() };
  saveCreateChat(key, nextChat);
  if (message !== undefined) void queryClient.invalidateQueries({ queryKey: createChatHistoryKey(key[1]) });

  let plan = hasMessage && message === undefined && lastTurn.response.type === "error" ? lastTurn.response.plan : undefined;
  try {
    const context = getCreateChatSource(nextChat, index);
    const { sourceIndex, activeAttachments, source, outputLanguage } = context;
    if (sourceIndex === index && !activeAttachments) {
      updateResponse(key, index, { type: "missingSource" });
      return;
    }
    if (action === "import") {
      updateResponse(key, index, { type: "importing" });
      const response = await apiRequest("POST", "/api/import-quiz", {
        text: source?.materialText ?? "",
        sourceImageUrl: source?.sourceImageUrl,
        documentImages: source?.documentImages,
      });
      const { id, title, questions }: Quiz = await response.json();
      const pendingReview = getPendingImportQuestions(questions).length;
      updateResponse(key, index, { type: "quiz", quiz: { id, title, questionCount: questions.length, pendingReview }, prompt: userMessage });
      void queryClient.invalidateQueries({ queryKey: ["/api/quizzes"] });
      return;
    }

    if (!plan) {
      const reply = await requestCreateChatReply(key, nextChat, index, context);
      if (reply.type === "reply") {
        updateResponse(key, index, normalizeCreateChatAnswer(reply));
        return;
      }
      if (reply.type === "lecture") {
        updateResponse(key, index, reply);
        return;
      }
      if (!hasMessage) throw new Error();
      const { prompt, questionCount, difficulty, questionTypes } = reply;
      plan = { prompt, questionCount, difficulty, questionTypes };
    }

    if (!activeAttachments && (sourceIndex >= 0 || (chat.hasSources && !chat.source))) {
      updateResponse(key, index, { type: "missingSource" });
      return;
    }
    updateResponse(key, index, { type: "generating", progress: 0, message: "" });
    let progress = 0;
    const result = await generateQuizStream({
      ...source,
      ...plan,
      outputLanguage,
      sourceType: "material",
    }, event => {
      progress = advanceQuizGenerationProgress(progress, event.progress);
      updateResponse(key, index, { type: "generating", progress, message: event.message }, false);
    });
    recordQuiz(key, index, plan.prompt, result);
  } catch (error) {
    updateResponse(key, index, error instanceof QuizGenerationInterrupted
      ? { type: "interrupted" }
      : { type: "error", message: error instanceof Error ? error.message : "", plan });
  }
}

export async function resumeQuizInCreateChat(key: ChatKey, index: number) {
  const chat = queryClient.getQueryData<CreateChat>(key);
  if (!chat || isCreateChatBusy(chat)) return;
  const response = chat.turns[index]?.response;
  if (response?.type !== "paused") return;
  updateResponse(key, index, { ...response, type: "resuming", error: undefined });
  try {
    recordQuiz(key, index, response.prompt, await resumeQuizGeneration(response.draft.id));
  } catch (error) {
    updateResponse(key, index, { ...response, error: error instanceof Error ? error.message : "" });
  }
}
