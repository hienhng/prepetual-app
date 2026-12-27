import { lazy, Suspense, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation, useParams } from "wouter";
import { ArrowLeft, ArrowRight, Check, ChevronRight, ClipboardList, ListChecks, ListCollapse, MessageSquare, Minus, PanelLeft, PencilLine, Plus, RotateCcw, SlidersHorizontal, ToggleLeft } from "lucide-react";
import { ChatResponseActions } from "@/components/chat-response-actions";
import CreateChatComposer, { ChatAttachmentPreview } from "@/components/create-chat-composer";
import NewChatPrompt from "@/components/new-chat-prompt";
import { QuizLanguageSelect } from "@/components/quiz-language-select";
import { Button } from "@/components/ui/button";
import AskPipIcon from "@/components/ui/ask-pip-icon";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ChatAttachment } from "@/lib/create-chat-attachments";
import { toast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import {
  createChatHistoryKey, createChatKey, isCreateChatBusy, listCreateChats, readCreateChat, regenerateCreateChatReply, respondInCreateChat,
  resumeQuizInCreateChat, startCreateChat, updateCreateChatSettings, type ChatResponse, type CreateChatSettings,
} from "@/lib/create-chat";
import { useLanguage } from "@/lib/language-context";
import { localizeProgressMessage } from "@/lib/localized-progress";
import type { CreateChatLecture } from "@shared/create-chat";
import { DEFAULT_QUIZ_QUESTION_COUNT, MAX_QUIZ_QUESTION_COUNT, MIN_QUIZ_QUESTION_COUNT, type QuestionType } from "@shared/schema";
import "./create-chat.css";

const TypedMarkdownText = lazy(() => import("@/components/formatted-text").then(module => ({ default: module.TypedMarkdownText })));
const difficultyOptions = ["easy", "medium", "hard"] as const;
const questionTypeOptions = [
  { type: "multiple_choice", label: "quizGenerator.multipleChoice", icon: ListCollapse },
  { type: "selection", label: "quizGenerator.multipleCorrect", icon: ListChecks },
  { type: "true_false", label: "quizGenerator.trueFalse", icon: ToggleLeft },
  { type: "short_answer", label: "quizGenerator.shortAnswer", icon: PencilLine },
] as const satisfies ReadonlyArray<{ type: QuestionType; label: string; icon: typeof ClipboardList }>;

function ChatHistory({ chats, activeId, drawer = false }: {
  chats: ReturnType<typeof listCreateChats>;
  activeId: string;
  drawer?: boolean;
}) {
  const { t } = useLanguage();
  const newChat = (
    <Button asChild variant="outline" className="w-full shrink-0 justify-start gap-2 rounded-xl bg-background">
      <Link href="/chat/new"><Plus className="h-4 w-4" aria-hidden="true" />{t("createChat.newChat")}</Link>
    </Button>
  );

  return (
    <>
      {drawer ? <SheetClose asChild>{newChat}</SheetClose> : newChat}
      <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain" aria-label={t("createChat.history")}>
        {chats.length === 0 && <p className="px-2 py-2 text-sm text-muted-foreground">{t("createChat.emptyHistory")}</p>}
        <ul className="space-y-1">
          {chats.map(({ id, title }) => {
            const link = (
              <Link
                href={`/chat/${encodeURIComponent(id)}`}
                aria-current={id === activeId ? "page" : undefined}
                className="flex min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-primary/10 aria-[current=page]:font-medium aria-[current=page]:text-foreground"
                title={title}
              >
                <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{title}</span>
              </Link>
            );
            return <li key={id}>{drawer ? <SheetClose asChild>{link}</SheetClose> : link}</li>;
          })}
        </ul>
      </nav>
      <Button asChild variant="ghost" className="w-full shrink-0 justify-start gap-2 rounded-lg text-muted-foreground">
        <Link href="/dashboard"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("createChat.backToApp")}</Link>
      </Button>
    </>
  );
}

function ConversationSettings({ settings, onChange }: {
  settings: CreateChatSettings | undefined;
  onChange: (settings: CreateChatSettings) => void;
}) {
  const { t } = useLanguage();
  const quizDefaultsId = useId();
  const automaticCount = settings?.questionCount === undefined;
  const questionCount = settings?.questionCount ?? DEFAULT_QUIZ_QUESTION_COUNT;
  const questionTypes = settings?.questionTypes ?? [];
  const hasQuizDefaults = !automaticCount || Boolean(settings?.difficulty) || questionTypes.length > 0;

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-border bg-card" aria-labelledby={quizDefaultsId}>
        <div className="flex items-start gap-3 border-b border-border bg-primary/5 px-3 py-3 sm:px-4">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <ClipboardList className="size-5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <h3 id={quizDefaultsId} className="text-sm font-semibold">{t("createChat.quizDefaults")}</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{t("createChat.quizDefaultsDescription")}</p>
          </div>
          <Button type="button" variant="ghost" size="sm" disabled={!hasQuizDefaults} aria-label={t("createChat.resetQuizDefaults")}
            onClick={() => onChange({ questionCount: undefined, difficulty: undefined, questionTypes: undefined })}
            className="shrink-0 gap-1.5 rounded-lg px-2 text-muted-foreground" title={t("createChat.resetQuizDefaults")}>
            <RotateCcw className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t("createChat.reset")}</span>
          </Button>
        </div>
        <div className="space-y-4 p-3 sm:p-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <Label htmlFor={`${quizDefaultsId}-count`}>{t("quizGenerator.numQuestions")}</Label>
              <Button type="button" variant="outline" size="sm" aria-pressed={automaticCount} aria-label={t("createChat.autoQuestionCount")}
                onClick={() => onChange({ questionCount: automaticCount ? questionCount : undefined })}
                className="h-8 rounded-full px-3 text-xs aria-pressed:border-primary/40 aria-pressed:bg-primary/10 aria-pressed:text-primary"
                title={t("createChat.followPrompt")}>
                {t("createChat.auto")}
              </Button>
            </div>
            <div className="flex items-start gap-3">
              <div className="flex shrink-0 items-center gap-1 rounded-xl border border-input bg-background p-0.5">
                <Button type="button" variant="ghost" size="icon" className="size-8 rounded-lg" aria-label={t("createChat.fewerQuestions")}
                  disabled={questionCount <= MIN_QUIZ_QUESTION_COUNT} onClick={() => onChange({ questionCount: questionCount - 1 })}>
                  <Minus className="size-4" aria-hidden="true" />
                </Button>
                <output htmlFor={`${quizDefaultsId}-count`} className="w-7 text-center text-sm font-semibold tabular-nums">{questionCount}</output>
                <Button type="button" variant="ghost" size="icon" className="size-8 rounded-lg" aria-label={t("createChat.moreQuestions")}
                  disabled={questionCount >= MAX_QUIZ_QUESTION_COUNT} onClick={() => onChange({ questionCount: questionCount + 1 })}>
                  <Plus className="size-4" aria-hidden="true" />
                </Button>
              </div>
              <div className="min-w-0 flex-1 pt-1">
                <input id={`${quizDefaultsId}-count`} type="range" min={MIN_QUIZ_QUESTION_COUNT} max={MAX_QUIZ_QUESTION_COUNT}
                  value={questionCount} onChange={event => onChange({ questionCount: event.currentTarget.valueAsNumber })}
                  aria-valuetext={automaticCount ? t("createChat.followPrompt") : undefined}
                  className="block h-6 w-full cursor-pointer accent-primary focus-visible:rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                <div className="flex justify-between px-1 text-[11px] tabular-nums text-muted-foreground" aria-hidden="true">
                  <span>{MIN_QUIZ_QUESTION_COUNT}</span>
                  <span>{MAX_QUIZ_QUESTION_COUNT}</span>
                </div>
              </div>
            </div>
          </div>
          <div className="space-y-2">
            <p id={`${quizDefaultsId}-difficulty`} className="text-sm font-medium">{t("createChat.quizDifficulty")}</p>
            <ToggleGroup type="single" value={settings?.difficulty ?? "auto"} aria-labelledby={`${quizDefaultsId}-difficulty`}
              onValueChange={value => {
                if (value) onChange({ difficulty: difficultyOptions.find(option => option === value) });
              }}
              className="grid grid-cols-4 rounded-xl border border-border bg-muted/60 p-1">
              {(["auto", ...difficultyOptions] as const).map(option => (
                <ToggleGroupItem key={option} value={option} title={option === "auto" ? t("createChat.followPrompt") : undefined}
                  className="h-auto min-h-9 rounded-lg px-1.5 py-1 text-xs leading-tight text-muted-foreground data-[state=on]:bg-background data-[state=on]:font-semibold data-[state=on]:text-primary data-[state=on]:shadow-sm sm:text-sm">
                  {option === "auto" ? t("createChat.auto") : t(`quizGenerator.${option}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
          <fieldset aria-describedby={`${quizDefaultsId}-types-hint`}>
            <legend className="text-sm font-medium">{t("quizGenerator.questionTypes")}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {questionTypeOptions.map(({ type, label, icon: Icon }) => (
                <Label key={type} htmlFor={`${quizDefaultsId}-${type}`} className="flex min-h-14 cursor-pointer items-center gap-2 rounded-xl border border-input bg-background px-2.5 py-2 text-xs leading-snug transition-colors hover:bg-accent has-[[data-state=checked]]:border-primary/60 has-[[data-state=checked]]:bg-primary/5 sm:px-3 sm:text-sm">
                  <Icon className="hidden size-4 shrink-0 text-primary min-[390px]:block" aria-hidden="true" />
                  <span className="flex-1">{t(label)}</span>
                  <Checkbox id={`${quizDefaultsId}-${type}`} checked={questionTypes.includes(type)} onCheckedChange={checked => {
                    const nextTypes = checked ? [...questionTypes, type] : questionTypes.filter(option => option !== type);
                    onChange({ questionTypes: nextTypes.length ? nextTypes : undefined });
                  }} />
                </Label>
              ))}
            </div>
            <p id={`${quizDefaultsId}-types-hint`} className="mt-2 text-xs text-muted-foreground">{t("createChat.quizTypesHint")}</p>
          </fieldset>
        </div>
      </section>
      <QuizLanguageSelect value={settings?.outputLanguage ?? "auto"} onChange={outputLanguage => onChange({ outputLanguage })} />
    </div>
  );
}

function TypingBlocks() {
  return (
    <span className="chat-typing-blocks" aria-hidden="true">
      <span />
      <span />
      <span />
    </span>
  );
}

function copyAnswerWithMath(event: ClipboardEvent<HTMLDivElement>) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;

  const range = selection.getRangeAt(0).cloneRange();
  if (!event.currentTarget.contains(range.startContainer) || !event.currentTarget.contains(range.endContainer)) return;

  const formulaAt = (node: Node) => {
    const formula = (node instanceof Element ? node : node.parentElement)?.closest(".katex");
    return formula?.closest(".katex-display") ?? formula;
  };
  const firstFormula = formulaAt(range.startContainer);
  const lastFormula = formulaAt(range.endContainer);
  if (firstFormula) range.setStartBefore(firstFormula);
  if (lastFormula) range.setEndAfter(lastFormula);

  const fragment = range.cloneContents();
  const formulas = fragment.querySelectorAll(".katex annotation[encoding='application/x-tex']");
  if (!formulas.length) return;

  const copy = document.createElement("div");
  copy.append(fragment);
  event.clipboardData.setData("text/html", copy.innerHTML);
  for (const formula of formulas) {
    const display = formula.closest(".katex-display");
    const tex = formula.textContent;
    (display ?? formula.closest(".katex"))?.replaceWith(display ? `\n$$\n${tex}\n$$\n` : `$${tex}$`);
  }
  // Use rendered text so paragraphs and lists retain their line breaks.
  copy.className = "pointer-events-none fixed -left-[9999px] top-0 w-max whitespace-pre-wrap";
  copy.setAttribute("aria-hidden", "true");
  document.body.append(copy);
  try {
    event.clipboardData.setData("text/plain", copy.innerText.trim());
    event.preventDefault();
  } finally {
    copy.remove();
  }
}

function ChatLecture({ lecture }: { lecture: CreateChatLecture }) {
  const { t } = useLanguage();
  const [slideIndex, setSlideIndex] = useState(0);
  const titleId = useId();
  const { slides } = lecture;
  const slide = slides[slideIndex];

  return (
    <section aria-labelledby={titleId} className="w-full max-w-2xl rounded-2xl border border-primary/20 bg-card" data-testid="chat-lecture">
      <header className="rounded-t-2xl border-b border-primary/15 bg-primary/[0.06] px-4 py-3 sm:px-6">
        <h2 id={titleId} className="break-words text-base font-semibold">{lecture.title}</h2>
      </header>
      <div className="space-y-3 px-4 py-5 sm:px-6">
        <h3 className="break-words text-lg font-semibold sm:text-xl">{slide.title}</h3>
        <div onCopy={copyAnswerWithMath}>
          <Suspense fallback={<p className="whitespace-pre-wrap break-words">{slide.content}</p>}>
            <TypedMarkdownText content={slide.content} animate={false} className="break-words" charts />
          </Suspense>
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2.5 sm:px-5">
        <Button type="button" variant="ghost" size="sm" className="gap-1.5 px-2 sm:px-3" disabled={slideIndex === 0} onClick={() => setSlideIndex(index => index - 1)}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("common.back")}
        </Button>
        <span role="status" className="text-center text-xs tabular-nums text-muted-foreground">
          {t("study.slideLabel", { current: slideIndex + 1, total: slides.length })}
          <span className="sr-only">. {slide.title}</span>
        </span>
        <Button type="button" variant="ghost" size="sm" className="gap-1.5 px-2 sm:px-3" disabled={slideIndex === slides.length - 1} onClick={() => setSlideIndex(index => index + 1)}>
          {t("common.next")}
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </footer>
    </section>
  );
}

function AssistantReply({ response, preview, canRetry, busy, onRetry, onResume }: {
  response: Exclude<ChatResponse, { type: "generating" }>;
  preview?: string;
  canRetry: boolean;
  busy: boolean;
  onRetry: () => void;
  onResume: () => void;
}) {
  const { t } = useLanguage();
  const replyStatus = (
    <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
      <TypingBlocks />
      {t("createChat.replying")}
    </p>
  );

  if (preview) {
    return (
      <div aria-busy="true">
        <Suspense fallback={<p className="whitespace-pre-wrap break-words">{preview}</p>}>
          <TypedMarkdownText content={preview} animate={false} className="break-words" />
        </Suspense>
      </div>
    );
  }

  switch (response.type) {
    case "lecture":
      return <ChatLecture lecture={response} />;
    case "reply":
      return (
        <Suspense fallback={<p className="whitespace-pre-wrap break-words">{response.content}</p>}>
          {response.verificationSummary && (
            <details className="group text-muted-foreground">
              <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                <ChevronRight className="h-3.5 w-3.5 group-open:rotate-90" aria-hidden="true" />
                {t("createChat.answerChecks")}
              </summary>
              <div className="ml-3 mt-1 border-l border-border pl-3">
                <TypedMarkdownText content={response.verificationSummary} animate={false} className="break-words text-sm leading-relaxed text-muted-foreground" />
              </div>
            </details>
          )}
          <div onCopy={copyAnswerWithMath}>
            <TypedMarkdownText content={response.content} animate={false} className="break-words" charts />
          </div>
        </Suspense>
      );
    case "queued":
    case "replying":
      return replyStatus;
    case "importing":
      return <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
        <TypingBlocks />
        {t("createChat.importing")}
      </p>;
    case "quiz":
      return (
        <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/[0.09] via-card to-card p-4 sm:p-5" data-testid="chat-created-quiz">
          <div className="flex items-start gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
              <span className="chat-quiz-check absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background ring-2 ring-card" aria-hidden="true">
                <Check className="h-3 w-3" strokeWidth={3} />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-muted-foreground">{t("createChat.quizReady")}</p>
              <h2 className="mt-0.5 break-words text-lg font-semibold leading-tight">{response.quiz.title}</h2>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-primary/20 pt-3.5">
            <p className="min-w-0 flex-1 text-xs text-muted-foreground sm:text-sm">{t("createChat.quizSaved", { count: response.quiz.questionCount })}</p>
            <Button asChild size="sm" className="shrink-0 gap-1.5 rounded-xl">
              <Link href={`/quiz?id=${encodeURIComponent(response.quiz.id)}`}>
                {t(response.quiz.pendingReview ? "quiz.reviewQuestions" : "share.start")}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      );
    case "paused":
    case "resuming":
      return <div className="max-w-md space-y-3 rounded-2xl border bg-card p-4 text-sm">
        <p>{t("quizGeneration.savedCount", response.draft)}</p>
        {response.error && <p role="alert" className="text-destructive">{response.error}</p>}
        {response.type === "resuming"
          ? <p role="status" className="flex items-center gap-2 text-muted-foreground"><TypingBlocks />{t("quizGeneration.continuing")}</p>
          : <Button size="sm" variant="outline" onClick={onResume} disabled={busy}>{t("quizGeneration.continueGeneration")}</Button>}
      </div>;
    case "interrupted":
      return <div className="space-y-2 text-sm">
        <p role="status">{t("createChat.generationInterrupted")}</p>
        <Button asChild size="sm" variant="outline">
          <Link href="/history">{t("routeTitles.history")}</Link>
        </Button>
      </div>;
    case "missingSource":
      return <p role="alert" className="text-sm text-destructive">{t("createChat.sourceUnavailable")}</p>;
    case "error":
      return <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">{response.message || t("createChat.replyFailed")}</p>
        {canRetry && <Button size="sm" variant="outline" onClick={onRetry} disabled={busy}>{t("common.retry")}</Button>}
      </div>;
  }
}

function Conversation({ userId, id }: { userId: string; id: string }) {
  const { t } = useLanguage();
  const [, setLocation] = useLocation();
  const isNewChat = id === "new";
  const ChatControls = isNewChat ? "div" : "header";
  const key = useMemo(() => createChatKey(userId, id), [userId, id]);
  const { data: chat } = useQuery({ queryKey: key, queryFn: () => readCreateChat(key), enabled: !isNewChat });
  const { data: chats = [] } = useQuery({ queryKey: createChatHistoryKey(userId), queryFn: () => listCreateChats(userId) });
  const [input, setInput] = useState("");
  const [draftSettings, setDraftSettings] = useState<CreateChatSettings>();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const latestResponse = chat?.turns.at(-1)?.response.type;
  const turnCount = chat?.turns.length ?? 0;
  const busy = Boolean(chat && isCreateChatBusy(chat));
  const canCompose = isNewChat || Boolean(chat);

  useEffect(() => {
    if (latestResponse === "queued") void respondInCreateChat(key);
  }, [key, latestResponse]);

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const workspace = workspaceRef.current;
    if (!viewport || !workspace) return;

    // The mobile keyboard can shrink the visual viewport without changing 100dvh.
    const resize = () => {
      workspace.style.height = viewport.scale === 1 && viewport.height < window.innerHeight
        ? `${viewport.height}px`
        : "";
    };
    resize();
    viewport.addEventListener("resize", resize);
    return () => viewport.removeEventListener("resize", resize);
  }, []);

  useLayoutEffect(() => {
    const transcript = transcriptRef.current;
    if (!transcript) return;
    const scrollToLatest = () => {
      if (followLatest.current) transcript.scrollTop = transcript.scrollHeight;
    };
    scrollToLatest();
    const observer = new ResizeObserver(scrollToLatest);
    observer.observe(transcript);
    if (transcript.firstElementChild) observer.observe(transcript.firstElementChild);
    return () => observer.disconnect();
  }, []);

  function send(message: string, attachments: ChatAttachment[], action?: "import") {
    const prompt = action === "import" ? t("create.importExam") : message;
    if (isNewChat) {
      const path = startCreateChat(userId, prompt, { outputLanguage: draftSettings?.outputLanguage ?? "auto" }, draftSettings, attachments, action);
      setLocation(path, { replace: true });
      return;
    }
    followLatest.current = true;
    void respondInCreateChat(key, prompt, attachments, action);
  }

  return (
    <div ref={workspaceRef} className="create-chat-workspace grid h-dvh w-full grid-rows-[minmax(0,1fr)] overflow-hidden bg-background lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="hidden min-h-0 flex-col gap-4 border-r border-border/70 bg-muted/30 p-4 lg:flex" aria-labelledby="create-chat-history">
        <h2 id="create-chat-history" className="px-2 pt-2 text-sm font-semibold">{t("createChat.history")}</h2>
        <ChatHistory chats={chats} activeId={id} />
      </aside>

      <section className="flex min-h-0 min-w-0 flex-col" aria-label={t("chatbot.chatLabel")}>
        <ChatControls className={`flex min-h-16 shrink-0 items-center gap-2 px-3 py-2 sm:px-5 md:px-6 ${isNewChat ? "" : "border-b border-border/70"}`}>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="shrink-0 rounded-xl lg:hidden" aria-label={t("createChat.history")}>
                <PanelLeft className="h-5 w-5" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-[min(86vw,22rem)] flex-col gap-4 p-4 motion-reduce:animate-none">
              <SheetHeader className="pr-8 text-left">
                <SheetTitle>{t("createChat.history")}</SheetTitle>
                <SheetDescription className="sr-only">{t("createChat.historyDescription")}</SheetDescription>
              </SheetHeader>
              <ChatHistory chats={chats} activeId={id} drawer />
            </SheetContent>
          </Sheet>
          {!isNewChat && (
            <>
              <h1 className="flex min-w-0 flex-1 items-center gap-2.5 text-lg font-semibold tracking-tight">
                <span className="truncate">{t("createChat.title")}</span>
              </h1>
              <Button asChild variant="ghost" size="icon" className="shrink-0 rounded-xl lg:hidden">
                <Link href="/chat/new" aria-label={t("createChat.newChat")}><Plus className="h-5 w-5" aria-hidden="true" /></Link>
              </Button>
            </>
          )}
          {canCompose && (
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="ghost" className="ml-auto h-10 shrink-0 gap-2 rounded-xl px-2.5 sm:px-3" aria-label={t("createChat.settings")}>
                  <SlidersHorizontal className="h-5 w-5" aria-hidden="true" />
                  <span className="hidden sm:inline">{t("createChat.settings")}</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90dvh] w-[calc(100vw-1.5rem)] max-w-xl overflow-y-auto overscroll-contain rounded-2xl p-4 motion-reduce:animate-none sm:p-6">
                <DialogHeader className="pr-6 text-left">
                  <DialogTitle>{t("createChat.settings")}</DialogTitle>
                  <DialogDescription>{t("createChat.settingsDescription")}</DialogDescription>
                </DialogHeader>
                <ConversationSettings
                  settings={isNewChat ? draftSettings : chat?.settings}
                  onChange={settings => {
                    if (isNewChat) setDraftSettings(previous => ({ ...previous, ...settings }));
                    else updateCreateChatSettings(key, settings);
                  }}
                />
              </DialogContent>
            </Dialog>
          )}
        </ChatControls>
        {/* Keep the hidden math accessibility markup inside the transcript's scroll area. */}
        <div
          ref={transcriptRef}
          role="log"
          className={isNewChat ? "hidden" : "relative min-h-0 flex-1 overflow-y-auto overscroll-contain"}
          aria-label={t("createChat.messages")}
          onScroll={({ currentTarget }) => {
            followLatest.current = currentTarget.scrollHeight - currentTarget.scrollTop - currentTarget.clientHeight < 80;
          }}
        >
          <div className="mx-auto w-full max-w-3xl space-y-7 px-4 py-5 sm:space-y-9 sm:px-6 md:py-9">
            {!isNewChat && chat === null && <p className="py-6 text-center text-sm text-muted-foreground">{t("createChat.unavailable")}</p>}
            {chat?.turns.map(({ message, response, attachments: sentAttachments }, index) => (
              <div key={index} className="chat-turn space-y-5">
                <div className="chat-user-turn ml-auto flex max-w-[88%] flex-col items-end gap-2 sm:max-w-[76%]">
                  {Boolean(sentAttachments?.length) && (
                    <ul className="flex max-w-full flex-wrap justify-end gap-2" aria-label={t("createChat.attachments")}>
                      {sentAttachments?.map((attachment, fileIndex) => {
                        const content = chat.attachmentSources?.[index]?.[fileIndex];
                        return <ChatAttachmentPreview key={fileIndex} attachment={attachment} content={content} inTranscript />;
                      })}
                    </ul>
                  )}
                  {message && <p className="chat-sent-message max-w-full whitespace-pre-wrap break-words rounded-[1.25rem] rounded-br-md border border-primary/20 bg-primary/10 px-4 py-2.5 text-sm leading-relaxed sm:px-5 sm:py-3 sm:text-base">{message}</p>}
                  {response.type === "generating" && (
                    <div className="chat-generation-status w-full max-w-sm space-y-2.5 rounded-xl border border-border bg-card/70 px-3 py-2.5">
                      <div className="flex items-start justify-between gap-3 text-xs">
                        <p role="status" className="flex min-w-0 items-baseline gap-2 leading-snug text-muted-foreground">
                          <TypingBlocks />
                          <span>{localizeProgressMessage(response.message, t, "quizGeneration.creating")}</span>
                        </p>
                        <span className="shrink-0 font-semibold tabular-nums" aria-hidden="true">{Math.round(response.progress)}%</span>
                      </div>
                      <Progress value={response.progress} className="chat-generation-progress h-1.5 bg-muted/70" aria-label={t("quizGeneration.generationProgress")} />
                    </div>
                  )}
                </div>
                {response.type !== "generating" && (
                  <div className="chat-assistant-reply flex items-start gap-2.5 sm:gap-3">
                    <AskPipIcon
                      size={40}
                      variant={response.type === "queued" || response.type === "replying" ||
                        response.type === "importing" || response.type === "resuming" || chat.regeneratingTurn === index
                        ? "thinking"
                        : !busy && index === turnCount - 1 ? "idle" : "blink"}
                      className="shrink-0"
                      alt={t("createChat.title")}
                    />
                    <div className="min-w-0 flex-1 space-y-2 pt-2">
                      <AssistantReply
                        response={response}
                        preview={response.type === "replying" || chat.regeneratingTurn === index ? chat.replyPreview : undefined}
                        busy={busy}
                        canRetry={index === turnCount - 1}
                        onRetry={() => void respondInCreateChat(key)}
                        onResume={() => void resumeQuizInCreateChat(key, index)}
                      />
                      {response.type === "reply" && !(chat.regeneratingTurn === index && chat.replyPreview) && (
                        <ChatResponseActions
                          content={response.content}
                          busy={busy}
                          regenerating={chat.regeneratingTurn === index}
                          onRegenerate={() => {
                            void regenerateCreateChatReply(key, index).catch(() => {
                              toast({ title: t("chatbot.regenerateFailed"), variant: "destructive" });
                            });
                          }}
                        />
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
        {isNewChat ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto py-3">
            <div className="my-auto">
              <NewChatPrompt input={input} onInputChange={setInput} busy={busy} onSubmit={send} />
            </div>
          </div>
        ) : canCompose && (
          <div className="shrink-0">
            <CreateChatComposer input={input} onInputChange={setInput} placeholder={t("createChat.placeholder")} busy={busy} onSubmit={send} />
          </div>
        )}
      </section>
    </div>
  );
}

export default function CreateChatPage() {
  const { user } = useAuth();
  const { id } = useParams<{ id: string }>();
  return user && id ? <Conversation key={`${user.id}:${id}`} userId={user.id} id={id} /> : null;
}
