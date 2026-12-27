import { useEffect, useRef, useState, type ClipboardEvent, type Ref, type RefObject } from "react";
import { ArrowUp, FlaskConical, Import, Loader2, Paperclip, Type, X, Youtube } from "lucide-react";
import { AttachmentImagePreview, getAttachmentPreviewUrl } from "@/components/attachment-image-preview";
import { FileTypeIcon, SourceTypeIcon } from "@/components/file-type-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/hooks/use-toast";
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

const importCommand = "/import";
const skills = [
  { command: importCommand, description: "createChat.importSkillDescription", icon: Import },
  { command: "/demo", description: "createChat.demoSkillDescription", icon: FlaskConical },
] as const;
type ChatSkill = (typeof skills)[number];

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
  input, onInputChange, placeholder, onSubmit, busy, containerRef, inputRef, onBrowseFiles,
  existingAttachments = [], initialAttachments = [],
}: {
  input: string;
  onInputChange: (value: string) => void;
  placeholder: string;
  onSubmit: (message: string, attachments: ChatAttachment[], action?: "import") => boolean | void;
  busy?: boolean;
  containerRef?: Ref<HTMLDivElement>;
  inputRef?: RefObject<HTMLTextAreaElement>;
  onBrowseFiles?: (trigger: HTMLButtonElement) => void;
  existingAttachments?: { id: string; content: ChatAttachment; remove: () => void }[];
  initialAttachments?: ChatAttachment[];
}) {
  const { t } = useLanguage();
  const [drafts, setDrafts] = useState<DraftAttachment[]>(() => initialAttachments.map(content => ({
    ...content, id: crypto.randomUUID(), status: "ready", content,
  })));
  const [error, setError] = useState("");
  const [sourceDialog, setSourceDialog] = useState<"notes" | "youtube" | null>(null);
  const [sourceInput, setSourceInput] = useState("");
  const [dismissedCommandMenu, setDismissedCommandMenu] = useState(false);
  const [activeSkill, setActiveSkill] = useState<ChatSkill | null>(null);
  const internalInputRef = useRef<HTMLTextAreaElement>(null);
  const messageRef = inputRef ?? internalInputRef;
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pending = useRef(new Map<string, AbortController>());
  const commandQuery = input.trim().toLowerCase();
  const matchingSkills = !activeSkill && commandQuery.startsWith("/")
    ? skills.filter(({ command }) => command.startsWith(commandQuery)) : [];
  const showCommandMenu = !dismissedCommandMenu && matchingSkills.length > 0;
  const isImportSkill = activeSkill?.command === importCommand;
  const isDemoSkill = activeSkill?.command === "/demo";
  const hasAttachments = Boolean(existingAttachments.length || drafts.length);
  const ready = !busy && drafts.every(draft => draft.status === "ready");
  const canImport = ready && (hasAttachments || (isImportSkill && Boolean(commandQuery)));
  const canSend = isDemoSkill || (isImportSkill ? canImport : ready && Boolean(commandQuery || hasAttachments));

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
    if (files.length) {
      event.preventDefault();
      addFiles(files);
      return;
    }

    const text = event.clipboardData.getData("text/plain").trim();
    const kind = isPastedYouTubeLink(text) ? "youtube" : "notes";
    if (kind === "notes" && text.length <= MAX_CHAT_MESSAGE_CHARS) return;

    const { selectionStart, selectionEnd } = event.currentTarget;
    if (activeSkill && input.length - (selectionEnd - selectionStart) + text.length <= MAX_CHAT_MESSAGE_CHARS) return;

    event.preventDefault();
    addTextSource(text, kind);
  }

  function send(action?: "import") {
    if (action === "import" ? !canImport : !canSend) return;
    const message = input.trim();
    if (!isImportSkill && isPastedYouTubeLink(message)) {
      if (addTextSource(message, "youtube")) onInputChange("");
      return;
    }
    const attachments = [
      ...existingAttachments.map(({ content }) => content),
      ...drafts.flatMap(draft => draft.status === "ready" ? [draft.content] : []),
    ];
    if (action === "import" && isImportSkill && message) {
      attachments.push({ kind: "notes", mimeType: "text/plain", name: t("create.pastedTextLabel"), text: message });
    }
    if (onSubmit(message, attachments, action) === false) return;
    setActiveSkill(null);
    onInputChange("");
    setDrafts([]);
    setError("");
  }

  function selectSkill(skill: ChatSkill, text = "") {
    setActiveSkill(skill);
    setDismissedCommandMenu(true);
    onInputChange(text);
    messageRef.current?.focus();
  }

  function updateInput(value: string) {
    const typedCommand = !activeSkill && /^(\/\S+)\s+([\s\S]*)$/.exec(value.trimStart());
    const skill = typedCommand && skills.find(({ command }) => command === typedCommand[1].toLowerCase());
    if (skill && typedCommand) {
      selectSkill(skill, typedCommand[2].trimStart());
      return;
    }
    setDismissedCommandMenu(false);
    onInputChange(value);
  }

  function submitInput() {
    if (isImportSkill) {
      send("import");
    } else if (isDemoSkill) {
      toast({ title: t("createChat.demoSkillActivated") });
      setActiveSkill(null);
      onInputChange("");
    } else {
      const skill = showCommandMenu ? matchingSkills[0] : matchingSkills.find(({ command }) => command === commandQuery);
      if (skill) selectSkill(skill);
      else send();
    }
  }

  function addFromDialog() {
    if (!sourceDialog) return;
    addTextSource(sourceInput, sourceDialog);
    // Attachment processing and errors appear beside the other composer previews.
    setSourceDialog(null);
    setSourceInput("");
  }

  return (
    <div ref={containerRef} className="chat-composer mx-auto w-full max-w-3xl shrink-0 bg-background px-4 pt-2 sm:px-6">
      <form className="relative rounded-3xl border border-border bg-card/70 p-2 shadow-[0_4px_16px_hsl(var(--foreground)/0.05)] focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/20"
        onSubmit={event => { event.preventDefault(); submitInput(); }}
        onBlur={event => {
          if (showCommandMenu && !event.currentTarget.contains(event.relatedTarget)) {
            setDismissedCommandMenu(true);
          }
        }}
        onKeyDown={event => {
          if (event.key === "Escape" && showCommandMenu && !event.nativeEvent.isComposing) {
            event.preventDefault();
            setDismissedCommandMenu(true);
            messageRef.current?.focus();
          }
        }}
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
        <div className="flex min-w-0 items-start">
          {activeSkill && (
            <button type="button" aria-label={t("createChat.removeSkill", { command: activeSkill.command })}
              onClick={() => { setActiveSkill(null); messageRef.current?.focus(); }}
              className="shrink-0 py-2 pl-2.5 text-left font-mono text-base/6 font-bold text-yellow-700 dark:text-yellow-300 md:text-sm/6">
              {activeSkill.command}
            </button>
          )}
          <Textarea ref={messageRef} aria-label={t("chatbot.messageLabel")}
            placeholder={isImportSkill ? t("createChat.importInputPlaceholder") : placeholder} value={input}
            onChange={event => updateInput(event.target.value)} onPaste={handlePaste} maxLength={MAX_CHAT_MESSAGE_CHARS}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Backspace" && activeSkill && !input) {
                event.preventDefault();
                setActiveSkill(null);
              } else if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submitInput();
              }
            }}
            className={`min-h-10 max-h-28 min-w-0 flex-1 resize-none border-0 bg-transparent px-2.5 py-2 text-base/6 shadow-none [field-sizing:content] focus-visible:ring-0 focus-visible:ring-offset-0 md:text-sm/6 ${activeSkill ? "pl-1.5" : ""}`}
            rows={1} data-testid="create-chat-input"
          />
        </div>
        {showCommandMenu && (
          <ul aria-label={t("createChat.skills")} className="absolute bottom-full left-0 z-20 mb-1.5 max-h-56 w-72 max-w-full overflow-y-auto rounded-lg border border-border bg-popover p-0.5 shadow-md">
            {matchingSkills.map(skill => (
              <li key={skill.command}>
                <Button type="button" variant="ghost" onClick={() => selectSkill(skill)}
                  className="h-auto min-h-8 w-full justify-start gap-2 whitespace-normal rounded-md px-2 py-1 text-left text-xs font-bold text-yellow-700 hover:text-yellow-700 dark:text-yellow-300 dark:hover:text-yellow-300">
                  <skill.icon className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="shrink-0 font-mono">{skill.command}</span>
                  <span className="min-w-0 font-medium text-muted-foreground">{t(skill.description)}</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-1">
          <input ref={fileInputRef} type="file" multiple accept={CHAT_ATTACHMENT_ACCEPT} hidden onChange={event => {
            addFiles(Array.from(event.currentTarget.files ?? []));
            event.currentTarget.value = "";
          }} />
          <Button type="button" variant="ghost" size="icon"
            className="size-10 rounded-xl text-muted-foreground [@media_(hover:hover)]:hover:text-blue-600 dark:[@media_(hover:hover)]:hover:text-blue-400"
            aria-label={t("createChat.addAttachments")} title={t("createChat.addAttachments")} data-testid="button-source-upload"
            onClick={event => onBrowseFiles ? onBrowseFiles(event.currentTarget) : fileInputRef.current?.click()}>
            <Paperclip className="size-[18px]" aria-hidden="true" />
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
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <Button type="submit" size="icon" disabled={!canSend} aria-label={t("chatbot.send")} className="size-10 shrink-0 rounded-full">
              <ArrowUp className="size-[18px]" aria-hidden="true" />
            </Button>
          </div>
        </div>
        {error && <p role="alert" className="mt-2 break-words px-1 text-xs text-destructive">{error}</p>}
      </form>
    </div>
  );
}
