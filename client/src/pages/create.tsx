import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { motion } from "framer-motion";
import { MessageSquare, Zap, HistoryIcon } from "lucide-react";
import CreateChatComposer from "@/components/create-chat-composer";
import { FileUpload } from "@/components/file-upload";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { createChatHistoryKey, listCreateChats, startCreateChat } from "@/lib/create-chat";
import type { ChatAttachment } from "@/lib/create-chat-attachments";
import { useLanguage } from "@/lib/language-context";
import { useQuiz } from "@/lib/quiz-context";
import { useUpload } from "@/lib/upload-context";

function getRandomPromptIndex(total: number, currentIndex = -1) {
  if (total <= 1) return 0;
  if (currentIndex < 0 || currentIndex >= total) return Math.floor(Math.random() * total);

  const candidate = Math.floor(Math.random() * (total - 1));
  return candidate >= currentIndex ? candidate + 1 : candidate;
}

function openChatFromPrompt(promptBox: HTMLDivElement | null, navigate: () => void) {
  if (!promptBox?.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    navigate();
    return;
  }

  const from = promptBox.getBoundingClientRect();
  const revealMotion = { duration: 480, easing: "cubic-bezier(0.22, 0.8, 0.26, 1)" };
  const promptClip = (top: number, right: number, bottom: number, left: number) => {
    const insets = [from.top - top, right - from.right, bottom - from.bottom, from.left - left];
    return `inset(${insets.map(inset => `${Math.max(0, inset)}px`).join(" ")} round 2rem)`;
  };

  const animateWorkspace = (revealOnPage: boolean) => {
    const workspace = document.querySelector<HTMLElement>(".create-chat-workspace");
    if (!workspace) return;

    // Move the first turn out of the expanding prompt without stretching its text.
    const firstTurn = workspace.querySelector<HTMLElement>(".chat-user-turn");
    const turnBounds = firstTurn?.getBoundingClientRect();
    if (firstTurn && turnBounds?.height) {
      const x = from.left + (from.width - turnBounds.width) / 2 - turnBounds.left;
      const y = from.top + (from.height - turnBounds.height) / 2 - turnBounds.top;
      firstTurn.animate([
        { transform: `translate(${x}px, ${y}px)` },
        { transform: "translate(0, 0)" },
      ], revealMotion);
    }

    const settleMotion = { duration: 280, easing: revealMotion.easing, fill: "backwards" } as const;
    workspace.querySelector<HTMLElement>(".chat-composer")?.animate([
      { transform: "translateY(1rem)", opacity: 0 },
      { transform: "translateY(0)", opacity: 1 },
    ], { ...settleMotion, delay: 130 });
    workspace.querySelector<HTMLElement>(".chat-assistant-reply")?.animate([
      { transform: "translateY(0.35rem)", opacity: 0 },
      { transform: "translateY(0)", opacity: 1 },
    ], { ...settleMotion, delay: 200 });

    if (revealOnPage) {
      const { top, right, bottom, left } = workspace.getBoundingClientRect();
      workspace.animate([
        { clipPath: promptClip(top, right, bottom, left) },
        { clipPath: "inset(0px round 0px)" },
      ], revealMotion);
    }
  };

  const commitNavigation = () => flushSync(navigate);
  if (document.startViewTransition) {
    const root = document.documentElement;
    root.style.setProperty("--chat-prompt-clip", promptClip(0, root.clientWidth, root.clientHeight, 0));
    root.style.setProperty("--chat-reveal-duration", `${revealMotion.duration}ms`);
    root.style.setProperty("--chat-reveal-easing", revealMotion.easing);
    root.classList.add("opening-create-chat");
    const transition = document.startViewTransition(commitNavigation);
    void transition.ready.then(
      () => animateWorkspace(false),
      () => transition.updateCallbackDone.then(() => animateWorkspace(true), () => undefined),
    );
    const cleanup = () => {
      root.classList.remove("opening-create-chat");
      root.style.removeProperty("--chat-prompt-clip");
      root.style.removeProperty("--chat-reveal-duration");
      root.style.removeProperty("--chat-reveal-easing");
    };
    void transition.finished.then(cleanup, cleanup);
  } else {
    commitNavigation();
    animateWorkspace(true);
  }
}

export default function Create() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const { data: recentChats = [] } = useQuery({
    queryKey: createChatHistoryKey(userId),
    queryFn: () => listCreateChats(userId),
    enabled: Boolean(userId),
    select: chats => chats.slice(0, 3),
  });
  const { t, tArray } = useLanguage();
  const { sourceMaterial, extractedText, setSourceMaterial, setExtractedText } = useQuiz();
  const { activeJobs, acceptJobs, clearJobs, removeJob } = useUpload();
  const [showUpload, setShowUpload] = useState(() => activeJobs.some(job => job.accepted === false));
  const [quizPrompt, setQuizPrompt] = useState(sourceMaterial.prompt || (sourceMaterial.type === "prompt" ? extractedText || "" : ""));
  const [initialAttachments] = useState<ChatAttachment[]>(() => {
    const notes = sourceMaterial.manualText?.trim();
    const transcript = sourceMaterial.youtubeTranscript?.trim();
    return [
      ...(notes ? [{ name: t("create.pastedTextLabel"), kind: "notes" as const, mimeType: "text/plain", text: notes }] : []),
      ...(transcript ? [{
        name: sourceMaterial.youtubeUrl || t("create.youtubeLinkLabel"), kind: "youtube" as const, mimeType: "text/plain", text: transcript,
      }] : []),
    ];
  });
  const promptBoxRef = useRef<HTMLDivElement>(null);
  const uploadTriggerRef = useRef<HTMLButtonElement | null>(null);
  const isOpeningChat = useRef(false);
  const examplePrompts = tArray("create.examplePrompts");
  const examplePromptIndex = useRef(-1);
  const uploading = activeJobs.some(job => job.accepted === false && (job.status === "pending" || job.status === "processing"));

  const acceptedJobs = activeJobs.filter(job => job.accepted !== false && job.status === "completed");
  const uploadedAttachments = acceptedJobs.map<{ id: string; content: ChatAttachment; remove: () => void }>(job => ({
    id: job.jobId,
    content: {
      name: job.fileName,
      mimeType: job.fileType,
      text: job.isImageOnly ? undefined : job.text,
      image: job.isImageOnly ? job.imageDataUrl : undefined,
      documentImages: job.documentImages,
      previewImage: job.isImageOnly ? undefined : job.imageDataUrl,
    },
    remove: () => {
      clearLegacyUpload();
      removeJob(job.jobId);
    },
  }));
  if (!acceptedJobs.length && (sourceMaterial.uploadedText?.trim() || sourceMaterial.imageDataUrl || sourceMaterial.documentImages?.length)) {
    uploadedAttachments.push({
      id: "previous-upload",
      content: {
        name: t("create.document"),
        mimeType: sourceMaterial.imageDataUrl ? "image/*" : "",
        text: sourceMaterial.uploadedText ?? undefined,
        image: sourceMaterial.imageDataUrl ?? undefined,
        documentImages: sourceMaterial.documentImages,
      },
      remove: clearLegacyUpload,
    });
  }

  function clearLegacyUpload() {
    setSourceMaterial({ ...sourceMaterial, uploadedText: null, imageDataUrl: null, documentImages: [], isOfficeWithImages: false, isImageOnly: false });
  }

  useEffect(() => {
    const pending = activeJobs.filter(job => job.accepted === false);
    if (!pending.length || !pending.every(job => job.status === "completed")) return;
    if (!pending.some(job => job.text?.trim() || job.documentImages?.length || (job.isImageOnly && job.imageDataUrl))) return;
    acceptJobs(pending.map(job => job.jobId));
    setShowUpload(false);
  }, [activeJobs, acceptJobs]);

  function submit(message: string, attachments: ChatAttachment[], action?: "import") {
    if (!user || isOpeningChat.current) return false;
    isOpeningChat.current = true;
    const prompt = action === "import" ? t("create.importExam") : message;
    openChatFromPrompt(promptBoxRef.current, () => {
      if (activeJobs.length) void clearJobs();
      setSourceMaterial({ type: null, text: null, imageDataUrl: null, outputLanguage: sourceMaterial.outputLanguage });
      setExtractedText("");
      setLocation(startCreateChat(user.id, prompt, { outputLanguage: sourceMaterial.outputLanguage || "auto" }, undefined, attachments, action));
    });
    // Navigation unmounts the composer. Keep its draft intact for the outgoing snapshot.
    return false;
  }

  return (
    <div className="relative flex min-h-[calc(100dvh-8.5rem)] items-center justify-center overflow-hidden md:min-h-dvh">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        <motion.div
          className="absolute -left-24 -top-24 size-96 rounded-full bg-primary/10 blur-[120px]"
          animate={{ x: [0, 50, 0], y: [0, 30, 0] }}
          transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
        />
        <motion.div
          className="absolute -right-24 top-1/2 size-[30rem] rounded-full bg-violet-500/5 blur-[120px]"
          animate={{ x: [0, -40, 0], y: [0, 60, 0] }}
          transition={{ duration: 20, repeat: Infinity, ease: "linear" }}
        />
        <div className="absolute inset-0 opacity-[0.03]" style={{ backgroundImage: "radial-gradient(circle at 2px 2px, currentColor 1px, transparent 0)", backgroundSize: "24px 24px" }} />
      </div>

      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="relative z-10 w-full max-w-5xl space-y-8 px-4 py-8 md:px-6">
        <div className="space-y-3 pb-2 text-center">
          <h1 className="text-2xl font-black tracking-tight text-foreground md:text-4xl">
            {t("create.title")}
          </h1>
        </div>

        <CreateChatComposer
          landing
          containerRef={promptBoxRef}
          input={quizPrompt}
          onInputChange={setQuizPrompt}
          placeholder={t("createChat.placeholder")}
          onSubmit={submit}
          busy={uploading}
          existingAttachments={uploadedAttachments}
          initialAttachments={initialAttachments}
          onBrowseFiles={trigger => { uploadTriggerRef.current = trigger; setShowUpload(true); }}
          toolbar={
            <button type="button" onClick={() => {
              const index = getRandomPromptIndex(examplePrompts.length, examplePromptIndex.current);
              examplePromptIndex.current = index;
              setQuizPrompt(examplePrompts[index] ?? t("create.samplePrompt"));
            }} className="group flex min-w-0 items-center gap-2 rounded-xl px-2 py-2 text-left text-xs font-bold text-muted-foreground transition-colors hover:bg-primary/10 hover:text-foreground sm:text-sm"
              data-testid="button-sample-prompt">
              <Zap className="size-4 shrink-0 text-primary transition-transform group-hover:-rotate-6" aria-hidden="true" />
              {t("create.trySamplePrompt")}
            </button>
          }
        />

        {recentChats.length > 0 && (
          <nav aria-labelledby="recent-create-chats" className="space-y-2">
            <h2 id="recent-create-chats" className="px-1 text-sm font-semibold text-muted-foreground group flex gap-2 p-2">
              <HistoryIcon className = "w-5 h-5 text-muted-foreground"/>
              {t("createChat.recentChats")}
            </h2>
            <ol className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-background/70">
              {recentChats.map(({ id, title }) => (
                <li key={id}>
                  <Link
                    href={`/chat/${encodeURIComponent(id)}`}
                    className="flex min-h-11 min-w-0 items-center gap-3 px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    title={title}
                  >
                    <MessageSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate">{title}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </nav>
        )}

        <Dialog open={showUpload} onOpenChange={setShowUpload}>
          <DialogContent className="flex max-h-[90svh] w-[calc(100vw-2rem)] max-w-2xl flex-col overflow-hidden rounded-3xl"
            onCloseAutoFocus={event => {
              if (!uploadTriggerRef.current) return;
              event.preventDefault();
              uploadTriggerRef.current.focus();
            }}>
            <DialogHeader className="shrink-0 pr-6 text-left">
              <DialogTitle>{t("create.addStudyMaterials")}</DialogTitle>
              <DialogDescription>{t("create.uploadDocs")}</DialogDescription>
            </DialogHeader>
            <div className="min-h-0 overflow-y-auto">
              <FileUpload onTextExtracted={() => setShowUpload(false)} />
            </div>
          </DialogContent>
        </Dialog>
      </motion.div>
    </div>
  );
}
