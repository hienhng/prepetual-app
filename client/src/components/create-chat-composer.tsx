import { useEffect, useRef, useState, type ClipboardEvent, type Ref, type ReactNode } from "react";
import { ArrowUp, FileUp, Import, Loader2, Paperclip, SendHorizontal, Type, X, Youtube } from "lucide-react";
import { AttachmentImagePreview, getAttachmentPreviewUrl } from "@/components/attachment-image-preview";
import { FileTypeIcon, SourceTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  CHAT_ATTACHMENT_ACCEPT, CHAT_ATTACHMENT_MAX_FILE_MB, CHAT_ATTACHMENT_MAX_IMAGE_MB,
  getChatAttachmentType, isPastedYouTubeLink, prepareChatAttachment, prepareChatYouTubeAttachment,
  type ChatAttachment, type ChatAttachmentInfo,
} from "@/lib/create-chat-attachments";
import { useLanguage } from "@/lib/language-context";
import { MAX_CREATE_CHAT_ATTACHMENTS, MAX_CREATE_CHAT_FILE_NAME_CHARS, MAX_CREATE_CHAT_IMAGES } from "@shared/create-chat";
import { MAX_CHAT_MESSAGE_CHARS } from "@shared/quiz-chat";
import { MAX_SOURCE_TEXT_CHARS } from "@shared/schema";

type DraftAttachment = ChatAttachmentInfo & { id: string } & (
  | { status: "preparing" }
  | { status: "failed"; error?: string }
  | { status: "ready"; content: ChatAttachment }
);

export function ChatAttachmentPreview({ attachment, content, preparing, error, remove, inTranscript }: {
  attachment: ChatAttachmentInfo;
  content?: ChatAttachment;
  preparing?: boolean;
  error?: string;
  remove?: () => void;
  inTranscript?: boolean;
}) {
  const { t } = useLanguage();
  const { name, mimeType, kind } = attachment;
  const title = kind === "youtube" ? t("create.youtubeLinkLabel") : kind === "notes" ? t("create.pastedTextLabel") : name;
  const text = kind === "youtube" ? name : content?.text?.slice(0, 160);
  const thumbnailUrl = getAttachmentPreviewUrl(content?.previewImage, content?.image, content?.documentImages?.[0]);
  const inlineImage = Boolean(inTranscript && thumbnailUrl && mimeType.startsWith("image/"));

  return (
    <li className={`flex min-w-0 max-w-full gap-2 rounded-xl border p-1.5 text-xs ${inlineImage ? "flex-col items-start sm:max-w-sm" : "items-center sm:max-w-64"} ${remove ? "bg-muted/40" : "bg-background"} ${error ? "border-destructive/50" : "border-border"}`}>
      {thumbnailUrl ? <AttachmentImagePreview src={thumbnailUrl} name={title} inline={inlineImage} /> :
        kind ? <SourceTypeIcon type={kind === "notes" ? "text" : "youtube"} size="sm" /> :
          <FileTypeIcon fileName={name} mimeType={mimeType} size="sm" />}
      <span className="min-w-0 max-w-full flex-1">
        <span className="block truncate font-medium" title={title}>{title}</span>
        {text && <span className="block truncate text-muted-foreground" title={kind === "youtube" ? name : undefined}>{text}</span>}
        {preparing && (
          <span role="status" className="flex items-center gap-1 text-muted-foreground">
            <Loader2 className="size-3 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            {t("createChat.preparingAttachment")}
          </span>
        )}
        {error && <span role="alert" className="block break-words text-destructive">{error}</span>}
      </span>
      {remove && (
        <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0 rounded-lg text-muted-foreground"
          aria-label={t("createChat.removeAttachment", { name: kind === "notes" ? title : name })} onClick={remove}>
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </li>
  );
}

export default function CreateChatComposer({
  input, onInputChange, placeholder, onSubmit, busy, landing, containerRef, onBrowseFiles,
  existingAttachments = [], initialAttachments = [], toolbar,
}: {
  input: string;
  onInputChange: (value: string) => void;
  placeholder: string;
  onSubmit: (message: string, attachments: ChatAttachment[], action?: "import") => boolean | void;
  busy?: boolean;
  landing?: boolean;
  containerRef?: Ref<HTMLDivElement>;
  onBrowseFiles?: (trigger: HTMLButtonElement) => void;
  existingAttachments?: { id: string; content: ChatAttachment; remove: () => void }[];
  initialAttachments?: ChatAttachment[];
  toolbar?: ReactNode;
}) {
  const { t } = useLanguage();
  const [drafts, setDrafts] = useState<DraftAttachment[]>(() => initialAttachments.map(content => ({
    ...content, id: crypto.randomUUID(), status: "ready", content,
  })));
  const [error, setError] = useState("");
  const [sourceDialog, setSourceDialog] = useState<"notes" | "youtube" | null>(null);
  const [sourceInput, setSourceInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pending = useRef(new Map<string, AbortController>());
  const hasAttachments = Boolean(existingAttachments.length || drafts.length);
  const ready = !busy && drafts.every(draft => draft.status === "ready");
  const canSend = ready && Boolean(input.trim() || hasAttachments);

  useEffect(() => {
    const controllers = pending.current;
    return () => controllers.forEach(controller => controller.abort());
  }, []);

  function prepare(info: ChatAttachmentInfo, load: (signal: AbortSignal) => Promise<ChatAttachment>): DraftAttachment {
    const id = crypto.randomUUID();
    const controller = new AbortController();
    pending.current.set(id, controller);
    void load(controller.signal).then(
      content => {
        if (!controller.signal.aborted) setDrafts(current => current.map(draft => draft.id === id ? { ...info, id, status: "ready", content } : draft));
      },
      failure => {
        if (controller.signal.aborted) return;
        const message = info.kind === "youtube" && failure instanceof Error ? failure.message : undefined;
        setDrafts(current => current.map(draft => draft.id === id ? { ...info, id, status: "failed", error: message } : draft));
      },
    ).finally(() => pending.current.delete(id));
    return { ...info, id, status: "preparing" };
  }

  function addFiles(files: File[]) {
    const additions: DraftAttachment[] = [];
    let images = drafts.filter(({ mimeType }) => mimeType.startsWith("image/")).length;
    let problem = "";
    for (const file of files) {
      const mimeType = getChatAttachmentType(file);
      if (!mimeType) {
        problem ||= t("createChat.unsupportedAttachment", { name: file.name });
        continue;
      }
      const isImage = mimeType.startsWith("image/");
      const maxSize = isImage ? CHAT_ATTACHMENT_MAX_IMAGE_MB : CHAT_ATTACHMENT_MAX_FILE_MB;
      if (file.size === 0 || file.size > maxSize * 1024 * 1024) {
        problem ||= t(file.size === 0 ? "createChat.emptyAttachment" : "createChat.attachmentTooLarge", { name: file.name, maxSize });
        continue;
      }
      if (drafts.length + additions.length >= MAX_CREATE_CHAT_ATTACHMENTS) {
        problem ||= t("createChat.attachmentLimit", { count: MAX_CREATE_CHAT_ATTACHMENTS });
        break;
      }
      if (isImage && images >= MAX_CREATE_CHAT_IMAGES) {
        problem ||= t("createChat.imageLimit", { count: MAX_CREATE_CHAT_IMAGES });
        continue;
      }
      const name = file.name.slice(0, MAX_CREATE_CHAT_FILE_NAME_CHARS).trim() || t("create.document");
      additions.push(prepare({ name, mimeType }, signal => prepareChatAttachment(file, mimeType, signal)));
      if (isImage) images++;
    }
    setDrafts(current => [...current, ...additions]);
    setError(problem);
  }

  function addTextSource(value: string, kind: "notes" | "youtube") {
    const text = value.trim();
    if (!text) return false;
    if (kind === "youtube" && drafts.some(draft => draft.kind === "youtube" && draft.name === text)) return true;
    if (drafts.length >= MAX_CREATE_CHAT_ATTACHMENTS) {
      setError(t("createChat.attachmentLimit", { count: MAX_CREATE_CHAT_ATTACHMENTS }));
      return false;
    }
    if (kind === "youtube" && text.length > 2_048) {
      setError(t("createChat.youtubeFailed"));
      return false;
    }

    const mimeType = "text/plain";
    const name = kind === "youtube" ? text : t("create.pastedTextLabel");
    const info = { name, mimeType, kind };
    const attachment: DraftAttachment = kind === "youtube"
      ? prepare(info, signal => prepareChatYouTubeAttachment(text, signal))
      : { ...info, id: crypto.randomUUID(), status: "ready", content: { ...info, text: text.slice(0, MAX_SOURCE_TEXT_CHARS) } };
    setDrafts(current => [...current, attachment]);
    setError("");
    return true;
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData.files);
    const text = event.clipboardData.getData("text/plain").trim();
    if (!files.length && !text) return;
    event.preventDefault();
    if (files.length) addFiles(files);
    else addTextSource(text, isPastedYouTubeLink(text) ? "youtube" : "notes");
  }

  function send(action?: "import") {
    if (!canSend || (action === "import" && !hasAttachments)) return;
    const message = input.trim();
    if (isPastedYouTubeLink(message)) {
      if (addTextSource(message, "youtube")) onInputChange("");
      return;
    }
    const attachments = [
      ...existingAttachments.map(({ content }) => content),
      ...drafts.flatMap(draft => draft.status === "ready" ? [draft.content] : []),
    ];
    if (onSubmit(message, attachments, action) === false) return;
    onInputChange("");
    setDrafts([]);
    setError("");
  }

  function addFromDialog() {
    if (!sourceDialog) return;
    addTextSource(sourceInput, sourceDialog);
    // Attachment processing and errors appear beside the other composer previews.
    setSourceDialog(null);
    setSourceInput("");
  }

  return (
    <div ref={containerRef} className={landing ? "create-chat-prompt relative rounded-[2rem] border border-border/70 bg-background/90 p-2 shadow-[0_24px_80px_-35px_rgba(0,0,0,0.45)] backdrop-blur-xl" : "chat-composer mx-auto w-full max-w-3xl shrink-0 bg-background px-4 pt-2 sm:px-6"}>
      <form className={`border focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/20 ${landing ? "rounded-[1.45rem] border-border/50 bg-background/95 p-3 md:p-5" : "rounded-3xl border-border bg-card/70 p-2 shadow-[0_4px_16px_hsl(var(--foreground)/0.05)]"}`}
        onSubmit={event => { event.preventDefault(); send(); }}
        onDragOver={event => { if (event.dataTransfer.types.includes("Files")) event.preventDefault(); }}
        onDrop={event => {
          const files = Array.from(event.dataTransfer.files);
          if (files.length) { event.preventDefault(); addFiles(files); }
        }}>
        {hasAttachments && (
          <ul className="mb-1.5 flex max-h-28 flex-wrap gap-2 overflow-y-auto overscroll-contain px-1 pb-1 pt-0.5 sm:max-h-36" aria-label={t("createChat.attachments")}>
            {existingAttachments.map(({ id, content, remove }) => <ChatAttachmentPreview key={id} attachment={content} content={content} remove={remove} />)}
            {drafts.map(draft => (
              <ChatAttachmentPreview key={draft.id} attachment={draft} content={draft.status === "ready" ? draft.content : undefined}
                preparing={draft.status === "preparing"}
                error={draft.status === "failed" ? draft.error || t(draft.kind === "youtube" ? "createChat.youtubeFailed" : "createChat.attachmentFailed") : undefined}
                remove={() => {
                  pending.current.get(draft.id)?.abort();
                  setDrafts(current => current.filter(attachment => attachment.id !== draft.id));
                  setError("");
                }}
              />
            ))}
          </ul>
        )}
        <Textarea autoFocus={landing} aria-label={t("chatbot.messageLabel")} placeholder={placeholder} value={input}
          onChange={event => onInputChange(event.target.value)} onPaste={handlePaste} maxLength={MAX_CHAT_MESSAGE_CHARS}
          onKeyDown={event => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              send();
            }
          }}
          className={`min-w-0 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 ${landing ? "min-h-[132px] px-1 py-1 text-lg font-medium leading-relaxed md:text-xl" : "min-h-10 max-h-28 px-2.5 py-2 text-base/6 [field-sizing:content] md:text-sm/6"}`}
          rows={1} data-testid={landing ? "textarea-quiz-prompt" : "create-chat-input"}
        />
        <div className={`flex flex-wrap items-center gap-1 ${landing ? "mt-3 border-t border-border/60 pt-3" : ""}`}>
          <input ref={fileInputRef} type="file" multiple accept={CHAT_ATTACHMENT_ACCEPT} hidden onChange={event => {
            addFiles(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }} />
          <Button type="button" variant="ghost" size="icon"
            className="size-10 rounded-xl text-muted-foreground [@media_(hover:hover)]:hover:text-blue-600 dark:[@media_(hover:hover)]:hover:text-blue-400"
            aria-label={t("createChat.addAttachments")} title={t("createChat.addAttachments")} data-testid="button-source-upload"
            onClick={event => onBrowseFiles ? onBrowseFiles(event.currentTarget) : fileInputRef.current?.click()}>
            {landing ? <FileUp className="size-[18px]" aria-hidden="true" /> : <Paperclip className="size-[18px]" aria-hidden="true" />}
          </Button>
          <Dialog open={sourceDialog === "notes"} onOpenChange={open => { setSourceDialog(open ? "notes" : null); setSourceInput(""); }}>
            <DialogTrigger asChild>
              <Button type="button" variant="ghost" size="icon"
                className="size-10 rounded-xl text-muted-foreground [@media_(hover:hover)]:hover:text-violet-600 dark:[@media_(hover:hover)]:hover:text-violet-400"
                aria-label={t("create.pasteNotes")} title={t("create.pasteNotes")} data-testid="button-source-manual">
                <Type className="size-[18px]" aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <DialogContent aria-describedby={undefined} className="max-h-[85dvh] w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl">
              <DialogHeader><DialogTitle>{t("create.pasteNotes")}</DialogTitle></DialogHeader>
              <Textarea aria-label={t("create.pasteNotes")} value={sourceInput} onChange={event => setSourceInput(event.target.value)}
                className="min-h-40" placeholder={t("create.pastePlaceholder")} maxLength={MAX_SOURCE_TEXT_CHARS} data-testid="textarea-manual-text" />
              <Button type="button" onClick={addFromDialog} disabled={!sourceInput.trim()} data-testid="button-submit-manual-text">{t("createChat.attachNotes")}</Button>
            </DialogContent>
          </Dialog>
          <Dialog open={sourceDialog === "youtube"} onOpenChange={open => { setSourceDialog(open ? "youtube" : null); setSourceInput(""); }}>
            <DialogTrigger asChild>
              <Button type="button" variant="ghost" size="icon"
                className="size-10 rounded-xl text-muted-foreground [@media_(hover:hover)]:hover:text-red-600 dark:[@media_(hover:hover)]:hover:text-red-400"
                aria-label={t("create.youtubeLinkLabel")} title={t("create.youtubeLinkLabel")} data-testid="button-source-youtube">
                <Youtube className="size-[18px]" aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <DialogContent className="w-[calc(100vw-2rem)] rounded-2xl">
              <DialogHeader>
                <DialogTitle>{t("create.youtubeLinkLabel")}</DialogTitle>
                <DialogDescription>{t("create.youtubeLink")}</DialogDescription>
              </DialogHeader>
              <Input type="text" inputMode="url" aria-label={t("create.youtubeLinkLabel")} placeholder={t("create.youtubePlaceholder")}
                value={sourceInput} onChange={event => setSourceInput(event.target.value)} maxLength={2_048}
                onKeyDown={event => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    addFromDialog();
                  }
                }}
                data-testid="input-youtube-url" />
              <Button type="button" onClick={addFromDialog} disabled={!sourceInput.trim()} data-testid="button-fetch-youtube">{t("createChat.attachVideo")}</Button>
            </DialogContent>
          </Dialog>
          {toolbar}
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            {hasAttachments && (
              <Button type="button" variant="ghost" size="sm" onClick={() => send("import")} disabled={!ready}
                className="gap-1.5 rounded-xl px-2 text-muted-foreground" aria-label={t("create.importExam")} title={t("create.importHelp")}>
                <Import className="size-4" aria-hidden="true" />
                <span className="hidden sm:inline">{t("create.importExam")}</span>
              </Button>
            )}
            <Button type="submit" size="icon" disabled={!canSend} aria-label={t("chatbot.send")} className="size-10 shrink-0 rounded-full"
              data-testid={landing ? "button-submit-quiz-prompt" : undefined}>
              {landing ? <SendHorizontal className="size-[18px]" aria-hidden="true" /> : <ArrowUp className="size-[18px]" aria-hidden="true" />}
            </Button>
          </div>
        </div>
        {error && <p role="alert" className="mt-2 break-words px-1 text-xs text-destructive">{error}</p>}
      </form>
      {!landing && <p className="mt-2 hidden px-1 text-xs text-muted-foreground md:block">{t("chatbot.keyboardHint")}</p>}
    </div>
  );
}
