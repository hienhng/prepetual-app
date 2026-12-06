import { parseSelectionAnswer, encodeSelectionAnswer, isValidSelectionQuestion, isCorrectOption } from "@shared/selection-answer";
import { useState, useMemo, useRef, useEffect } from "react";
import { useLocation, Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { 
  Save, X, Plus, Trash2, Edit2, ChevronDown, ChevronUp, 
  Copy, ArrowUp, ArrowDown, Eye, EyeOff, CheckSquare, Square,
  Search, Filter, MoreHorizontal, GripVertical, Shuffle,
  ChevronLeft, ChevronRight, FileText, ListChecks, ToggleLeft,
  ImagePlus, Image as ImageIcon, Sparkles, Loader2, Download, Bug, Wrench
} from "lucide-react";
import "katex/dist/katex.min.css";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { hasMarkdownTable, MathText, QuizText } from "@/components/formatted-text";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useQuiz } from "@/lib/quiz-context";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { type Question, type QuestionType, QUIZ_CATEGORIES, type QuizCategory } from "@shared/schema";
import { getCategoryIcon, getCategoryStorageKey, getCategoryTranslationKey } from "@/lib/category-icons";
import { useLanguage } from "@/lib/language-context";
import { confirmImportedQuestion, getPendingImportQuestions } from "@shared/import-review";

type ViewMode = "edit" | "preview";
type QuestionFilter = "all" | "selection" | "multiple_choice" | "true_false" | "short_answer" | "needs_review";

export default function EditQuizPage() {
  const [, setLocation] = useLocation();
  const { currentQuiz, setCurrentQuiz } = useQuiz();
  const { toast } = useToast();
  const { t } = useLanguage();
  
  const [title, setTitle] = useState(currentQuiz?.title || "");
  const [questions, setQuestions] = useState<Question[]>(
    (currentQuiz?.questions as Question[]) || []
  );
  const [category, setCategory] = useState<QuizCategory>(
    getCategoryStorageKey((currentQuiz as any)?.category) as QuizCategory
  );
  const [expandedIndex, setExpandedIndex] = useState<number | null>(0);
  const [isSaving, setIsSaving] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("edit");
  const [selectedQuestions, setSelectedQuestions] = useState<Set<string>>(new Set());
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<QuestionFilter>("all");
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isRevising, setIsRevising] = useState<number | null>(null);
  const [reviseDialogIndex, setReviseDialogIndex] = useState<number | null>(null);
  const [reviseSelectedAnswer, setReviseSelectedAnswer] = useState<string>("");
  const [previewIndex, setPreviewIndex] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const pendingImportCount = getPendingImportQuestions(questions).length;

  useEffect(() => {
    if (currentQuiz) {
      setTitle(currentQuiz.title || "");
      setQuestions((currentQuiz.questions as Question[]) || []);
      setCategory(getCategoryStorageKey((currentQuiz as any).category) as QuizCategory);
    }
  }, [currentQuiz?.id]);

  const questionStats = useMemo(() => {
    const stats = { selection: 0, multiple_choice: 0, true_false: 0, short_answer: 0 };
    questions.forEach(q => {
      if (q.type in stats) stats[q.type as keyof typeof stats]++;
    });
    return stats;
  }, [questions]);

  const filteredQuestions = useMemo(() => {
    return questions.filter((q, idx) => {
      const matchesSearch = q.question.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesType = typeFilter === "needs_review" ? Boolean(q.importReview) : typeFilter === "all" || q.type === typeFilter;
      return matchesSearch && matchesType;
    });
  }, [questions, searchQuery, typeFilter]);

  const getQuestionIndex = (question: Question) => {
    return questions.findIndex(q => q.id === question.id);
  };

  if (!currentQuiz) {
    return (
      <div className="container mx-auto px-4 py-16 text-center">
        <Edit2 className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">{t('editQuiz.noQuizToEdit')}</h2>
        <p className="text-muted-foreground mb-4">
          {t('editQuiz.noQuizToEditDesc')}
        </p>
        <Link href="/generate">
          <Button data-testid="button-go-generate">{t('editQuiz.createQuiz')}</Button>
        </Link>
      </div>
    );
  }
  const handleExportPdf = async () => {
    if (isExporting) return;
    setIsExporting(true);
    toast({
      title: t('common.loading') || "Processing",
      description: "Preparing your quiz PDF...",
    });

    try {
      const { downloadQuizPdf } = await import("@/lib/quiz-pdf");
      await downloadQuizPdf({ title, category, questions });

      toast({
        title: "Export Success",
        description: "Your quiz has been successfully exported to PDF.",
        variant: "success" as any,
      });
    } catch (error) {
      console.error("PDF generation failed:", error);
      toast({
        title: t('common.error'),
        description: error instanceof Error ? error.message : "Failed to generate PDF. Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };
  const handleQuestionChange = (index: number, field: keyof Question, value: any) => {
    setQuestions((previous) => previous.map((question, questionIndex) => questionIndex === index ? { ...question, [field]: value } : question));
  };

  const confirmImportReview = (index: number) => {
    try {
      const confirmed = confirmImportedQuestion(questions[index]);
      setQuestions((previous) => previous.map((question, questionIndex) => questionIndex === index ? confirmed : question));
      toast({ title: "Question confirmed", description: "Save your changes when you finish reviewing." });
    } catch (error) {
      toast({ title: "Review needed", description: error instanceof Error ? error.message : "Check this question's answer.", variant: "destructive" });
    }
  };

  const handleOptionChange = (questionIndex: number, optionIndex: number, value: string) => {
    const updated = [...questions];
    const question = updated[questionIndex];
    const options = [...(question.options || [])];
    const previousOption = options[optionIndex];
    let { correctAnswer } = question;
    if (question.type === "selection" && correctAnswer) {
      correctAnswer = encodeSelectionAnswer(parseSelectionAnswer(correctAnswer).map(option => option === previousOption ? value : option));
    } else if (question.type === "multiple_choice" && correctAnswer === previousOption) {
      correctAnswer = value;
    }
    options[optionIndex] = value;
    updated[questionIndex] = { ...question, options, correctAnswer };
    setQuestions(updated);
  };

  const addOption = (questionIndex: number) => {
    const updated = [...questions];
    const options = [...(updated[questionIndex].options || [])];
    options.push(`${String.fromCharCode(65 + options.length)}) New option`);
    updated[questionIndex] = { ...updated[questionIndex], options };
    setQuestions(updated);
  };

  const removeOption = (questionIndex: number, optionIndex: number) => {
    const updated = [...questions];
    const question = updated[questionIndex];
    const options = [...(question.options || [])];
    let { correctAnswer } = question;
    if (question.type === "selection" && correctAnswer) {
      correctAnswer = encodeSelectionAnswer(parseSelectionAnswer(correctAnswer).filter(option => option !== options[optionIndex]));
    } else if (question.type === "multiple_choice" && correctAnswer === options[optionIndex]) {
      correctAnswer = "";
    }
    options.splice(optionIndex, 1);
    updated[questionIndex] = { ...question, options, correctAnswer };
    setQuestions(updated);
  };

  const addQuestion = (type: QuestionType = "multiple_choice") => {
    const newQuestion: Question = {
      id: `new-${Date.now()}`,
      type,
      question: type === "true_false" ? "New true/false statement" : "New question",
      options: (type === "multiple_choice" || type === "selection") 
        ? ["A) Option 1", "B) Option 2", "C) Option 3", "D) Option 4"]
        : type === "true_false" 
        ? ["True", "False"]
        : undefined,
      correctAnswer: type === "selection" ? encodeSelectionAnswer(["A) Option 1", "B) Option 2"]) : type === "multiple_choice" 
        ? "A) Option 1" 
        : type === "true_false"
        ? "True"
        : "",
      explanation: "",
    };
    setQuestions([...questions, newQuestion]);
    setExpandedIndex(questions.length);
    toast({ title: t('editQuiz.questionAdded'), description: t('editQuiz.questionAddedDesc', { type: type.replace("_", " ") }) });
  };

  const duplicateQuestion = (index: number) => {
    const original = questions[index];
    const duplicate: Question = {
      ...original,
      id: `dup-${Date.now()}`,
      question: `${original.question} (copy)`,
    };
    const updated = [...questions];
    updated.splice(index + 1, 0, duplicate);
    setQuestions(updated);
    setExpandedIndex(index + 1);
    toast({ title: t('editQuiz.questionDuplicated') });
  };

  const moveQuestion = (index: number, direction: "up" | "down") => {
    if (direction === "up" && index === 0) return;
    if (direction === "down" && index === questions.length - 1) return;
    
    const updated = [...questions];
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    [updated[index], updated[targetIndex]] = [updated[targetIndex], updated[index]];
    setQuestions(updated);
    setExpandedIndex(targetIndex);
  };

  const removeQuestion = (index: number) => {
    if (questions.length <= 1) {
      toast({ title: t('editQuiz.cannotRemove'), description: t('editQuiz.atLeastOneQuestion'), variant: "destructive" });
      return;
    }
    const updated = [...questions];
    const removedId = updated[index].id;
    updated.splice(index, 1);
    setQuestions(updated);
    setSelectedQuestions(prev => {
      const newSet = new Set(prev);
      newSet.delete(removedId);
      return newSet;
    });
    setExpandedIndex(null);
    toast({ title: t('editQuiz.questionRemoved') });
  };

  const toggleSelectQuestion = (questionId: string) => {
    setSelectedQuestions(prev => {
      const newSet = new Set(prev);
      if (newSet.has(questionId)) {
        newSet.delete(questionId);
      } else {
        newSet.add(questionId);
      }
      return newSet;
    });
  };

  const selectAll = () => {
    if (selectedQuestions.size === filteredQuestions.length) {
      setSelectedQuestions(new Set());
    } else {
      setSelectedQuestions(new Set(filteredQuestions.map(q => q.id)));
    }
  };

  const deleteSelected = () => {
    if (selectedQuestions.size === questions.length) {
      toast({ title: t('editQuiz.cannotDeleteAll'), description: t('editQuiz.atLeastOneQuestion'), variant: "destructive" });
      return;
    }
    const updated = questions.filter(q => !selectedQuestions.has(q.id));
    setQuestions(updated);
    setSelectedQuestions(new Set());
    setExpandedIndex(null);
    setShowDeleteDialog(false);
    toast({ title: t('editQuiz.questionsDeleted'), description: t('editQuiz.questionsDeletedDesc', { count: selectedQuestions.size }) });
  };

  const shuffleQuestions = () => {
    const shuffled = [...questions].sort(() => Math.random() - 0.5);
    setQuestions(shuffled);
    toast({ title: t('editQuiz.questionsShuffled') });
  };

  const shuffleOptions = () => {
    setQuestions(previous => previous.map(question => {
      if ((question.type !== "multiple_choice" && question.type !== "selection") || !question.options || question.options.length < 2) {
        return question;
      }

      const options = [...question.options];
      for (let index = options.length - 1; index > 0; index--) {
        const swapIndex = Math.floor(Math.random() * (index + 1));
        [options[index], options[swapIndex]] = [options[swapIndex], options[index]];
      }
      if (options.every((option, index) => option === question.options?.[index])) {
        options.push(options.shift()!);
      }
      return { ...question, options };
    }));
    toast({ title: t('editQuiz.optionsShuffled') });
  };

  const expandAll = () => {
    setExpandedIndex(-1);
  };

  const collapseAll = () => {
    setExpandedIndex(null);
  };

  const handleImageUpload = (questionIndex: number, file: File) => {
    if (!file.type.startsWith('image/')) {
      toast({ title: t('settings.invalidFileType'), description: t('settings.invalidFileTypeDescription'), variant: "destructive" });
      return;
    }
    
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: t('settings.fileTooLarge'), description: t('settings.fileTooLargeDescription'), variant: "destructive" });
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const imageUrl = e.target?.result as string;
      handleQuestionChange(questionIndex, "imageUrl", imageUrl);
      toast({ title: t('editQuiz.imageAdded') });
    };
    reader.readAsDataURL(file);
  };

  const removeQuestionImage = (questionIndex: number) => {
    handleQuestionChange(questionIndex, "imageUrl", undefined);
    toast({ title: t('editQuiz.imageRemoved') });
  };

  const handleSave = async (): Promise<boolean> => {
    if (questions.some(question => !question.importReview && question.type === "selection" && !isValidSelectionQuestion(question))) {
      toast({ title: t("common.error"), description: t("quizGenerator.selectionValidation"), variant: "destructive" });
      return false;
    }
    setIsSaving(true);
    try {
      const response = await apiRequest("PUT", `/api/quiz/${currentQuiz.id}`, {
        title,
        questions,
        category,
      });
      const updatedQuiz = await response.json();
      setQuestions(updatedQuiz.questions);
      setCurrentQuiz(updatedQuiz);
      queryClient.invalidateQueries({ queryKey: ["/api/quizzes"] });
      toast({ title: t('editQuiz.quizSaved'), description: t('editQuiz.quizSavedDesc') });
      return true;
    } catch (error) {
      toast({ title: t('common.error'), description: t('editQuiz.saveFailed'), variant: "destructive" });
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleAiRevise = (questionIndex: number) => {
    const q = questions[questionIndex];
    setReviseDialogIndex(questionIndex);
    setReviseSelectedAnswer(q.correctAnswer);
  };

  const confirmAiRevise = async () => {
    if (reviseDialogIndex === null) return;
    const questionIndex = reviseDialogIndex;
    setReviseDialogIndex(null);
    setIsRevising(questionIndex);
    try {
      const response = await apiRequest("POST", `/api/quiz/${currentQuiz.id}/ai-revise`, {
        questionIndex,
        userCorrectAnswer: reviseSelectedAnswer,
      });
      const updatedQuiz = await response.json();
      setQuestions(updatedQuiz.questions);
      setCurrentQuiz(updatedQuiz);
      queryClient.invalidateQueries({ queryKey: ["/api/quizzes"] });
      toast({ title: t('editQuiz.questionRevised'), description: t('editQuiz.questionRevisedDesc', { number: questionIndex + 1 }) });
    } catch (error) {
      toast({ title: t('editQuiz.reviseFailed'), description: t('common.errorDesc'), variant: "destructive" });
    } finally {
      setIsRevising(null);
    }
  };

  const handleStartQuiz = async () => {
    if (pendingImportCount) {
      toast({ title: "Review imported questions", description: `Confirm the ${pendingImportCount} flagged questions before starting.`, variant: "destructive" });
      return;
    }
    const saved = await handleSave();
    if (saved) {
      setLocation("/quiz");
    }
  };

  const getTypeBadgeVariant = (type: QuestionType) => {
    switch (type) {
      case "selection": return "default";
      case "multiple_choice": return "default";
      case "true_false": return "secondary";
      case "short_answer": return "outline";
      default: return "default";
    }
  };

  const getTypeLabel = (type: QuestionType) => {
    switch (type) {
      case "selection": return t("quizGenerator.selection");
      case "multiple_choice": return "MC";
      case "true_false": return "T/F";
      case "short_answer": return "SA";
      default: return type;
    }
  };

  return (
    <div className="container mx-auto px-4 py-6 max-w-4xl">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="space-y-6"
      >
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Edit2 className="h-6 w-6" />
              {t('editQuiz.title')}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {t('editQuiz.subtitle')}
            </p>
          </div>
          <div className="flex gap-2 flex-wrap">
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => setViewMode(viewMode === "edit" ? "preview" : "edit")}
              data-testid="button-toggle-view"
            >
              {viewMode === "edit" ? <Eye className="h-4 w-4 mr-1" /> : <EyeOff className="h-4 w-4 mr-1" />}
              {viewMode === "edit" ? t('common.preview') : t('common.edit')}
            </Button>
            <Button variant="outline" size="sm" onClick={handleExportPdf} disabled={isExporting} data-testid="button-export-pdf">
              {isExporting ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Download className="h-4 w-4 mr-1" />}
              {t('editQuiz.exportPdf')}
            </Button>
            <Button size="sm" onClick={handleStartQuiz} disabled={pendingImportCount > 0} data-testid="button-start-edited">
              {t('editQuiz.startQuiz')}
            </Button>
          </div>
        </div>

        {pendingImportCount > 0 && (
          <div role="status" className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-2" data-testid="import-review-summary">
            <p className="font-semibold">{t('editQuiz.reviewSummary', { total: questions.length, count: pendingImportCount })}</p>
            <p className="text-sm text-muted-foreground">{t("editQuiz.reviewHelp")}</p>
            <Button variant="outline" size="sm" onClick={() => { setTypeFilter("needs_review"); setSearchQuery(""); setExpandedIndex(-1); setViewMode("edit"); }}>{t("editQuiz.showFlagged")}</Button>
            {(currentQuiz.sourceImages?.length || currentQuiz.sourceImageUrl) && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">{t("editQuiz.sourceImages")}</summary>
                <div className="mt-3 space-y-3">
                  {Array.from(new Set([...(currentQuiz.sourceImages || []), ...(currentQuiz.sourceImageUrl ? [currentQuiz.sourceImageUrl] : [])])).map((image, index) => <img key={index} src={image} alt={`Original source ${index + 1}`} className="max-w-full rounded-lg border" />)}
                </div>
              </details>
            )}
          </div>
        )}

        <AnimatePresence mode="wait">
          {viewMode === "edit" ? (
            <motion.div
              key="edit"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Card className="md:col-span-2">
                  <CardHeader className="py-2.5">
                    <CardTitle className="text-sm font-medium">{t('editQuiz.quizTitle')}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Input
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={t('editQuiz.enterQuizTitle')}
                      className="text-lg font-medium"
                      data-testid="input-quiz-title"
                    />
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="py-2.5">
                    <CardTitle className="text-sm font-medium">{t('common.category')}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Select value={category} onValueChange={(v: QuizCategory) => setCategory(v)}>
                      <SelectTrigger data-testid="select-category">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {QUIZ_CATEGORIES.map((cat) => {
                          const Icon = getCategoryIcon(cat);
                          return (
                            <SelectItem key={cat} value={cat} data-testid={`select-item-${cat.toLowerCase().replace(/[^a-z]/g, "-")}`}>
                              <div className="flex items-center gap-2">
                                <Icon className="h-4 w-4" />
                                {t(getCategoryTranslationKey(cat))}
                              </div>
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </CardContent>
                </Card>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <Badge variant="outline" className="gap-1">
                  <ListChecks className="h-3 w-3" />
                  {t('editQuiz.totalQuestionsCount', { count: questions.length })}
                </Badge>
                {questionStats.selection > 0 && <Badge variant="default">{t("quizGenerator.selection")}: {questionStats.selection}</Badge>}
                {questionStats.multiple_choice > 0 && (
                  <Badge variant="default" className="gap-1">MC: {questionStats.multiple_choice}</Badge>
                )}
                {questionStats.true_false > 0 && (
                  <Badge variant="secondary" className="gap-1">T/F: {questionStats.true_false}</Badge>
                )}
                {questionStats.short_answer > 0 && (
                  <Badge variant="outline" className="gap-1">SA: {questionStats.short_answer}</Badge>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder={t('editQuiz.searchQuestions')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                    data-testid="input-search-questions"
                  />
                </div>
                <Select value={typeFilter} onValueChange={(v: QuestionFilter) => setTypeFilter(v)}>
                  <SelectTrigger className="w-[160px]" data-testid="select-type-filter">
                    <Filter className="h-4 w-4 mr-2" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t('editQuiz.allTypes')}</SelectItem>
                    <SelectItem value="needs_review">{t('editQuiz.needsReview')} ({pendingImportCount})</SelectItem>
                    <SelectItem value="selection">{t("quizGenerator.selection")}</SelectItem>
                    <SelectItem value="multiple_choice">{t('quizGenerator.multipleChoice')}</SelectItem>
                    <SelectItem value="true_false">{t('quizGenerator.trueFalse')}</SelectItem>
                    <SelectItem value="short_answer">{t('quizGenerator.shortAnswer')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap border-b pb-3">
                <div className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={selectAll}
                    data-testid="button-select-all"
                  >
                    {selectedQuestions.size === filteredQuestions.length && filteredQuestions.length > 0 ? (
                      <CheckSquare className="h-4 w-4 mr-1" />
                    ) : (
                      <Square className="h-4 w-4 mr-1" />
                    )}
                    {selectedQuestions.size > 0 ? t('editQuiz.selectedCount', { count: selectedQuestions.size }) : t('editQuiz.selectAll')}
                  </Button>
                  
                  {selectedQuestions.size > 0 && (
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setShowDeleteDialog(true)}
                      data-testid="button-delete-selected"
                    >
                      <Trash2 className="h-4 w-4 mr-1" />
                      {t('common.delete')}
                    </Button>
                  )}
                </div>
                
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={expandAll} data-testid="button-expand-all">
                    <ChevronDown className="h-4 w-4 mr-1" />
                    {t('editQuiz.expandAll')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={collapseAll} data-testid="button-collapse-all">
                    <ChevronUp className="h-4 w-4 mr-1" />
                    {t('editQuiz.collapse')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={shuffleQuestions} data-testid="button-shuffle">
                    <Shuffle className="h-4 w-4 mr-1" />
                    {t('editQuiz.shuffle')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={shuffleOptions}
                    disabled={!questions.some(question => (question.type === "multiple_choice" || question.type === "selection") && (question.options?.length || 0) > 1)}
                    data-testid="button-shuffle-options"
                  >
                    <Shuffle className="h-4 w-4 mr-1" />
                    {t('editQuiz.shuffleOptions')}
                  </Button>
                  
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" size="sm" data-testid="button-add-question">
                        <Plus className="h-4 w-4 mr-1" />
                        {t('common.add')}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => addQuestion("selection")}><CheckSquare className="h-4 w-4 mr-2" />{t("quizGenerator.selection")}</DropdownMenuItem>
                      <DropdownMenuItem onClick={() => addQuestion("multiple_choice")}>
                        <ListChecks className="h-4 w-4 mr-2" />
                        {t('quizGenerator.multipleChoice')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => addQuestion("true_false")}>
                        <ToggleLeft className="h-4 w-4 mr-2" />
                        {t('quizGenerator.trueFalse')}
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => addQuestion("short_answer")}>
                        <FileText className="h-4 w-4 mr-2" />
                        {t('quizGenerator.shortAnswer')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              <div className="space-y-3">
                {filteredQuestions.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    {searchQuery || typeFilter !== "all" 
                      ? t('editQuiz.noQuestionsMatch') 
                      : t('editQuiz.noQuestionsYet')}
                  </div>
                ) : (
                  filteredQuestions.map((question) => {
                    const index = getQuestionIndex(question);
                    const isExpanded = expandedIndex === -1 || expandedIndex === index;
                    
                    return (
                      <Card 
                        key={question.id} 
                        className={`transition-all ${selectedQuestions.has(question.id) ? "ring-2 ring-primary" : ""} ${isRevising === index ? "opacity-60 pointer-events-none" : ""}`}
                        data-testid={`card-question-${index}`}
                      >
                        <CardHeader className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <Checkbox
                              checked={selectedQuestions.has(question.id)}
                              onCheckedChange={() => toggleSelectQuestion(question.id)}
                              data-testid={`checkbox-question-${index}`}
                            />
                            
                            <div 
                              className="flex-1 flex items-center gap-2 cursor-pointer min-w-0"
                              onClick={() => setExpandedIndex(expandedIndex === index ? null : index)}
                            >
                              <Badge variant={getTypeBadgeVariant(question.type)} className="shrink-0">
                                {getTypeLabel(question.type)}
                              </Badge>
                              {question.importReview && <Badge variant="outline" className="shrink-0 border-amber-500 text-amber-700 dark:text-amber-300">{t("editQuiz.needsReview")}</Badge>}
                              <span className="text-sm text-muted-foreground shrink-0">
                                {isRevising === index ? <Loader2 className="h-3.5 w-3.5 animate-spin inline" /> : t('quizPlayer.questionNumberShort', { number: index + 1 })}
                              </span>
                              {question.imageUrl && (
                                <ImageIcon className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              )}
                              <MathText content={question.question} className="text-sm font-medium truncate" />
                            </div>
                            
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => moveQuestion(index, "up")}
                                disabled={index === 0}
                                data-testid={`button-move-up-${index}`}
                              >
                                <ArrowUp className="h-4 w-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => moveQuestion(index, "down")}
                                disabled={index === questions.length - 1}
                                data-testid={`button-move-down-${index}`}
                              >
                                <ArrowDown className="h-4 w-4" />
                              </Button>
                              
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button size="icon" variant="ghost">
                                    <MoreHorizontal className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem
                                    onClick={() => handleAiRevise(index)}
                                    disabled={isRevising !== null}
                                  >
                                    {isRevising === index ? (
                                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    ) : (
                                      <Bug className="h-4 w-4 mr-2" />
                                    )}
                                    {t('editQuiz.aiRevise')}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onClick={() => duplicateQuestion(index)}>
                                    <Copy className="h-4 w-4 mr-2" />
                                    {t('common.duplicate')}
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem 
                                    onClick={() => removeQuestion(index)}
                                    className="text-destructive"
                                  >
                                    <Trash2 className="h-4 w-4 mr-2" />
                                    {t('common.delete')}
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                              
                              {isExpanded ? (
                                <ChevronUp 
                                  className="h-4 w-4 text-muted-foreground cursor-pointer" 
                                  onClick={() => setExpandedIndex(null)}
                                />
                              ) : (
                                <ChevronDown 
                                  className="h-4 w-4 text-muted-foreground cursor-pointer"
                                  onClick={() => setExpandedIndex(index)}
                                />
                              )}
                            </div>
                          </div>
                        </CardHeader>

                        <AnimatePresence>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.2 }}
                            >
                              <CardContent className="space-y-4 pt-0 px-4 pb-4">
                                {question.importReview && (
                                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 space-y-3">
                                    <p className="text-sm font-medium">{question.importReview.sourceLabel}: {question.importReview.reason}</p>
                                    {question.importReview.modelDraft && (
                                      <div className="space-y-1 text-sm">
                                        <p>{t("editQuiz.modelReviewDraft")}</p>
                                        {question.importReview.modelDraft.uncertainty && <p>{question.importReview.modelDraft.uncertainty}</p>}
                                      </div>
                                    )}
                                    <details>
                                      <summary className="cursor-pointer text-sm font-medium">{t("editQuiz.originalText")}</summary>
                                      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm">{question.importReview.sourceText}</pre>
                                    </details>
                                    <Label htmlFor={`review-answer-${index}`}>{t("editQuiz.confirmAnswer")}</Label>
                                    {question.type === "short_answer" ? (
                                      <Input id={`review-answer-${index}`} value={question.correctAnswer} onChange={(event) => handleQuestionChange(index, "correctAnswer", event.target.value)} placeholder={t("editQuiz.enterAnswer")} />
                                    ) : question.type === "selection" ? (
                                      <div className="space-y-2">
                                        <p className="text-sm">{t("editQuiz.selectAllHelp")}</p>
                                        {question.selectionMode === "truth_statements" && (
                                          <Button size="sm" variant={question.correctAnswer === "[]" ? "secondary" : "outline"} aria-pressed={question.correctAnswer === "[]"} onClick={() => handleQuestionChange(index, "correctAnswer", "[]")}>
                                            {t("editQuiz.noTrueStatements")}
                                          </Button>
                                        )}
                                      </div>
                                    ) : (
                                      <select id={`review-answer-${index}`} className="w-full rounded-md border bg-background p-2 text-sm" value={question.correctAnswer} onChange={(event) => handleQuestionChange(index, "correctAnswer", event.target.value)}>
                                        <option value="">{t("editQuiz.selectCorrect")}</option>
                                        {question.options?.map((option, optionIndex) => <option key={optionIndex} value={option}>{String.fromCharCode(65 + optionIndex)}. {option}</option>)}
                                      </select>
                                    )}
                                    <Button size="sm" variant="outline" onClick={() => confirmImportReview(index)} data-testid={`confirm-import-${index}`}>{t("editQuiz.confirmQuestion")}</Button>
                                  </div>
                                )}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                  <div className="space-y-2">
                                    <Label className="text-xs text-muted-foreground">{t('editQuiz.questionType')}</Label>
                                    <Select
                                      value={question.type}
                                      onValueChange={(value: QuestionType) => {
                                        handleQuestionChange(index, "type", value);
                                        if (value === "selection") {
                                          const options = question.options?.length ? question.options : question.importReview ? [] : ["Option 1", "Option 2", "Option 3", "Option 4"];
                                          handleQuestionChange(index, "options", options);
                                          handleQuestionChange(index, "correctAnswer", question.importReview ? "" : encodeSelectionAnswer(options.slice(0, 2)));
                                        } else if (question.type === "selection" && value === "multiple_choice") {
                                          handleQuestionChange(index, "correctAnswer", parseSelectionAnswer(question.correctAnswer)[0] || question.options?.[0] || "");
                                        } else if (value === "true_false") {
                                          handleQuestionChange(index, "options", ["True", "False"]);
                                          handleQuestionChange(index, "correctAnswer", "True");
                                        } else if (value === "multiple_choice" && (!question.options || question.options.length < 2)) {
                                          handleQuestionChange(index, "options", ["A) Option 1", "B) Option 2", "C) Option 3", "D) Option 4"]);
                                          handleQuestionChange(index, "correctAnswer", "A) Option 1");
                                        } else if (value === "short_answer") {
                                          handleQuestionChange(index, "options", undefined);
                                          if (question.type === "selection") handleQuestionChange(index, "correctAnswer", parseSelectionAnswer(question.correctAnswer)[0] || "");
                                        }
                                      }}
                                    >
                                      <SelectTrigger data-testid={`select-type-${index}`}>
                                        <SelectValue />
                                      </SelectTrigger>
                                      <SelectContent>
                                        <SelectItem value="selection">{t("quizGenerator.selection")}</SelectItem>
                    <SelectItem value="multiple_choice">{t('quizGenerator.multipleChoice')}</SelectItem>
                                        <SelectItem value="true_false">{t('quizGenerator.trueFalse')}</SelectItem>
                                        <SelectItem value="short_answer">{t('quizGenerator.shortAnswer')}</SelectItem>
                                      </SelectContent>
                                    </Select>
                                    {question.type === "selection" && <label className="flex items-center gap-2 text-xs">
                                      <Checkbox checked={question.selectionMode === "truth_statements"} onCheckedChange={checked => handleQuestionChange(index, "selectionMode", checked ? "truth_statements" : undefined)} />
                                      {t("editQuiz.groupedStatements")}
                                    </label>}
                                  </div>
                                  
                                  {question.type !== "multiple_choice" && question.type !== "selection" && !question.importReview && (
                                    <div className="space-y-2">
                                      <Label className="text-xs text-muted-foreground">{t('quizResults.correctAnswer')}</Label>
                                      <div 
                                        className="px-3 py-2 rounded-md border bg-green-500/10 border-green-500/30 text-sm"
                                        data-testid={`text-answer-${index}`}
                                      >
                                        <QuizText content={question.correctAnswer} />
                                        <span className="ml-2 text-xs text-green-600 dark:text-green-400">({t('editQuiz.cannotBeEdited')})</span>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="space-y-2">
                                  <Label className="text-xs text-muted-foreground">{t('editQuiz.questionText')}</Label>
                                  <Textarea
                                    value={question.question}
                                    onChange={(e) => handleQuestionChange(index, "question", e.target.value)}
                                    className="min-h-[80px]"
                                    data-testid={`input-question-${index}`}
                                  />
                                  {hasMarkdownTable(question.question) && (
                                    <div className="min-w-0 space-y-2 rounded-md border bg-muted/30 p-3">
                                      <span className="text-xs text-muted-foreground">{t("common.preview")}</span>
                                      <QuizText content={question.question} className="text-sm" />
                                    </div>
                                  )}
                                </div>

                                <div className="space-y-2">
                                  <Label className="text-xs text-muted-foreground">{t('editQuiz.questionImageOptional')}</Label>
                                  {question.imageUrl ? (
                                    <div className="relative group">
                                      <img 
                                        src={question.imageUrl} 
                                        alt={t("editQuiz.questionImage")} 
                                        className="max-h-48 rounded-lg border object-contain"
                                      />
                                      <Button
                                        size="icon"
                                        variant="destructive"
                                        onClick={() => removeQuestionImage(index)}
                                        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity"
                                        data-testid={`button-remove-image-${index}`}
                                      >
                                        <X className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  ) : (
                                    <label 
                                      className="flex flex-col items-center justify-center w-full h-24 border-2 border-dashed rounded-lg cursor-pointer hover:bg-muted/50 transition-colors"
                                      data-testid={`label-upload-image-${index}`}
                                    >
                                      <div className="flex flex-col items-center justify-center">
                                        <ImagePlus className="h-6 w-6 text-muted-foreground mb-1" />
                                        <span className="text-xs text-muted-foreground">{t('editQuiz.clickToAddImage')}</span>
                                      </div>
                                      <input 
                                        type="file" 
                                        className="hidden" 
                                        accept="image/*"
                                        onChange={(e) => {
                                          const file = e.target.files?.[0];
                                          if (file) handleImageUpload(index, file);
                                          e.target.value = '';
                                        }}
                                        data-testid={`input-image-${index}`}
                                      />
                                    </label>
                                  )}
                                </div>

                                {(question.type === "multiple_choice" || question.type === "selection") && (
                                  <div className="space-y-2">
                                    <Label className="text-xs text-muted-foreground">{question.type === "selection" ? t("quizGenerator.selectionHint") : t('editQuiz.answerOptionsReorder')}</Label>
                                    <div className="space-y-2">
                                      {question.options?.map((option, optIndex) => (
                                        <div key={optIndex} className="flex gap-2 items-center group">
                                          {question.type === "selection" && <Checkbox aria-label={"Correct option " + (optIndex + 1)} checked={isCorrectOption(option, question)} onCheckedChange={checked => {
                                            const correct = parseSelectionAnswer(question.correctAnswer);
                                            handleQuestionChange(index, "correctAnswer", encodeSelectionAnswer(checked ? [...correct, option] : correct.filter(answer => answer !== option)));
                                          }} />}
                                          <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-medium shrink-0 ${
                                            isCorrectOption(option, question) 
                                              ? "bg-green-500/20 text-green-600 dark:text-green-400 ring-1 ring-green-500" 
                                              : "bg-muted text-muted-foreground"
                                          }`}>
                                            {String.fromCharCode(65 + optIndex)}
                                          </div>
                                          <div 
                                            className={`min-w-0 flex-1 px-3 py-2 rounded-md border text-sm ${
                                              isCorrectOption(option, question) 
                                                ? "bg-green-500/10 border-green-500/30" 
                                                : "bg-muted/50 border-border"
                                            }`}
                                            data-testid={`text-option-${index}-${optIndex}`}
                                          >
                                            {(question.importReview || question.type === "selection") ? (
                                              <div className="space-y-2">
                                                <Textarea rows={1} className="min-h-9" aria-label={`Question ${index + 1} option ${optIndex + 1}`} value={option} onChange={(event) => handleOptionChange(index, optIndex, event.target.value)} />
                                                {hasMarkdownTable(option) && <QuizText content={option} />}
                                              </div>
                                            ) : <QuizText content={option} />}
                                            {isCorrectOption(option, question) && (
                                              <span className="ml-2 text-xs text-green-600 dark:text-green-400">({t(question.importReview ? "editQuiz.selectedForReview" : "common.correct")})</span>
                                            )}
                                          </div>
                                          <div className="flex gap-1">
                                            {(question.importReview || question.type === "selection") && <Button size="icon" variant="ghost" aria-label={t("editQuiz.removeOption")} onClick={() => removeOption(index, optIndex)}><Trash2 className="h-4 w-4" /></Button>}
                                            <Button
                                              size="icon"
                                              variant="ghost"
                                              onClick={() => {
                                                if (optIndex > 0) {
                                                  const newOptions = [...(question.options || [])];
                                                  [newOptions[optIndex - 1], newOptions[optIndex]] = [newOptions[optIndex], newOptions[optIndex - 1]];
                                                  handleQuestionChange(index, "options", newOptions);
                                                }
                                              }}
                                              disabled={optIndex === 0}
                                              className="shrink-0 h-8 w-8"
                                              data-testid={`button-move-option-up-${index}-${optIndex}`}
                                            >
                                              <ChevronUp className="h-4 w-4" />
                                            </Button>
                                            <Button
                                              size="icon"
                                              variant="ghost"
                                              onClick={() => {
                                                if (optIndex < (question.options?.length || 0) - 1) {
                                                  const newOptions = [...(question.options || [])];
                                                  [newOptions[optIndex], newOptions[optIndex + 1]] = [newOptions[optIndex + 1], newOptions[optIndex]];
                                                  handleQuestionChange(index, "options", newOptions);
                                                }
                                              }}
                                              disabled={optIndex === (question.options?.length || 0) - 1}
                                              className="shrink-0 h-8 w-8"
                                              data-testid={`button-move-option-down-${index}-${optIndex}`}
                                            >
                                              <ChevronDown className="h-4 w-4" />
                                            </Button>
                                          </div>
                                        </div>
                                      ))}
                                      {(question.importReview || question.type === "selection") && <Button size="sm" variant="outline" onClick={() => addOption(index)}>{t("editQuiz.addOption")}</Button>}
                                    </div>
                                  </div>
                                )}

                                <div className="space-y-2">
                                  <Label className="text-xs text-muted-foreground">{t('quizPlayer.explanation')} ({t('editQuiz.shownAfterAnswering')})</Label>
                                  <Textarea
                                    value={question.explanation || ""}
                                    onChange={(e) => handleQuestionChange(index, "explanation", e.target.value)}
                                    placeholder={t('editQuiz.explanationPlaceholder')}
                                    className="min-h-[60px]"
                                    data-testid={`input-explanation-${index}`}
                                  />
                                  {question.explanation && hasMarkdownTable(question.explanation) && (
                                    <div className="min-w-0 rounded-md border bg-muted/30 p-3 text-sm">
                                      <QuizText content={question.explanation} />
                                    </div>
                                  )}
                                </div>
                              </CardContent>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </Card>
                    );
                  })
                )}
              </div>

              <div className="flex justify-between gap-2 pt-4 border-t">
                <Button variant="outline" onClick={handleSave} disabled={isSaving} data-testid="button-save-quiz">
                  <Save className="h-4 w-4 mr-1" />
                  {isSaving ? t('common.saving') : t('common.saveChanges')}
                </Button>
                <Button onClick={handleStartQuiz} data-testid="button-start-quiz">
                  {t('editQuiz.startQuiz')}
                </Button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="preview"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="space-y-6"
            >
              <Card className="overflow-hidden">
                <div className="bg-gradient-to-r from-primary/10 to-primary/5 p-6">
                  <h2 className="text-xl font-bold">{title || t('editQuiz.untitledQuiz')}</h2>
                  <p className="text-sm text-muted-foreground mt-1">
                    {t('editQuiz.totalQuestionsCount', { count: questions.length })}
                  </p>
                </div>
                
                <CardContent className="p-6">
                  <div className="flex items-center justify-between mb-6">
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setPreviewIndex(Math.max(0, previewIndex - 1))}
                        disabled={previewIndex === 0}
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setPreviewIndex(Math.min(questions.length - 1, previewIndex + 1))}
                        disabled={previewIndex === questions.length - 1}
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  
                  <AnimatePresence mode="wait">
                    {questions[previewIndex] && (
                      <motion.div
                        key={previewIndex}
                        initial={{ opacity: 0, x: 20 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -20 }}
                        className="space-y-4"
                      >
                        {questions[previewIndex].importReview?.modelDraft && (
                          <p className="text-sm text-muted-foreground">{t("editQuiz.modelReviewDraft")}</p>
                        )}
                        <div className="flex items-start gap-3">
                          <Badge variant={getTypeBadgeVariant(questions[previewIndex].type)}>
                            {getTypeLabel(questions[previewIndex].type)}
                          </Badge>
                          <div className="min-w-0 flex-1 text-lg font-medium">
                            <QuizText content={questions[previewIndex].question} />
                          </div>
                        </div>
                        
                        {questions[previewIndex].imageUrl && (
                          <div className="ml-8">
                            <img 
                              src={questions[previewIndex].imageUrl} 
                              alt={t("editQuiz.questionImage")} 
                              className="max-h-48 rounded-lg border object-contain"
                            />
                          </div>
                        )}
                        
                        {(questions[previewIndex].type === "multiple_choice" || questions[previewIndex].type === "selection") && (
                          <div className="space-y-2 ml-8">
                            {questions[previewIndex].options?.map((option, i) => (
                              <div
                                key={i}
                                className={`p-3 rounded-lg border ${
                                  isCorrectOption(option, questions[previewIndex])
                                    ? "border-green-500 bg-green-500/10"
                                    : "border-border"
                                }`}
                              >
                                <QuizText content={option} />
                                {isCorrectOption(option, questions[previewIndex]) && (
                                  <Badge variant="outline" className="ml-2 text-green-600">{t(questions[previewIndex].importReview ? "editQuiz.selectedForReview" : "common.correct")}</Badge>
                                )}
                              </div>
                            ))}
                            {questions[previewIndex].importReview && questions[previewIndex].selectionMode === "truth_statements" && questions[previewIndex].correctAnswer === "[]" && (
                              <p className="text-sm text-muted-foreground">{t("editQuiz.noTrueStatements")}</p>
                            )}
                          </div>
                        )}
                        
                        {questions[previewIndex].type === "true_false" && (
                          <div className="space-y-2 ml-8">
                            {["True", "False"].map((option) => (
                              <div
                                key={option}
                                className={`p-3 rounded-lg border ${
                                  isCorrectOption(option, questions[previewIndex])
                                    ? "border-green-500 bg-green-500/10"
                                    : "border-border"
                                }`}
                              >
                                {option}
                                {isCorrectOption(option, questions[previewIndex]) && (
                                  <Badge variant="outline" className="ml-2 text-green-600">{t(questions[previewIndex].importReview ? "editQuiz.selectedForReview" : "common.correct")}</Badge>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                        
                        {questions[previewIndex].type === "short_answer" && (
                          <div className="ml-8 p-3 rounded-lg border border-green-500 bg-green-500/10">
                            <span className="text-sm text-muted-foreground">{t(questions[previewIndex].importReview ? "editQuiz.answerForReview" : "quizResults.correctAnswer")}: </span>
                            <QuizText content={questions[previewIndex].correctAnswer} />
                          </div>
                        )}
                        
                        {questions[previewIndex].explanation && (
                          <div className="ml-8 p-3 rounded-lg bg-muted/50">
                            <span className="text-sm font-medium">{t('quizPlayer.explanation')}: </span>
                            <QuizText content={questions[previewIndex].explanation} className="text-sm text-muted-foreground" />
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </CardContent>
              </Card>
              
              <div className="flex flex-wrap gap-2 justify-center">
                {questions.map((_, i) => (
                  <button
                    key={i}
                    onClick={() => setPreviewIndex(i)}
                    className={`w-8 h-8 rounded-full text-sm font-medium transition-all ${
                      i === previewIndex
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted hover:bg-muted/80"
                    }`}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('editQuiz.deleteCountQuestions', { count: selectedQuestions.size })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('editQuiz.deleteSelectedDesc')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={deleteSelected} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={reviseDialogIndex !== null} onOpenChange={(open) => { if (!open) setReviseDialogIndex(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Bug className="h-5 w-5" />
              {t('editQuiz.whichAnswerIsCorrect')}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div>
                <p className="mb-3">{t('editQuiz.aiReviseDesc')}</p>
                {reviseDialogIndex !== null && (
                  <div className="text-left">
                    <div className="mb-3 min-w-0 text-sm font-medium text-foreground">
                      <QuizText content={questions[reviseDialogIndex]?.question || ""} />
                    </div>
                    {questions[reviseDialogIndex]?.type === "short_answer" ? (
                      <Input
                        value={reviseSelectedAnswer}
                        onChange={(e) => setReviseSelectedAnswer(e.target.value)}
                        placeholder={t('editQuiz.typeCorrectAnswer')}
                        data-testid="input-revise-answer"
                      />
                    ) : questions[reviseDialogIndex]?.type === "selection" ? (
                      <div className="space-y-2">
                        <p>{t("quizGenerator.selectionHint")}</p>
                        {questions[reviseDialogIndex].selectionMode === "truth_statements" && <Button variant="outline" onClick={() => setReviseSelectedAnswer("[]")}>{t("editQuiz.noTrueStatements")}</Button>}
                        {questions[reviseDialogIndex].options?.map((option, i) => <label key={i} className="flex items-center gap-3 p-3 rounded-lg border cursor-pointer">
                          <Checkbox checked={parseSelectionAnswer(reviseSelectedAnswer).includes(option)} onCheckedChange={checked => {
                            const correct = parseSelectionAnswer(reviseSelectedAnswer);
                            setReviseSelectedAnswer(encodeSelectionAnswer(checked ? [...correct, option] : correct.filter(answer => answer !== option)));
                          }} />
                          <QuizText content={option} inControl />
                        </label>)}
                      </div>
                    ) : (
                      <RadioGroup
                        value={reviseSelectedAnswer}
                        onValueChange={setReviseSelectedAnswer}
                        className="space-y-2"
                      >
                        {(questions[reviseDialogIndex]?.options || []).map((option, i) => (
                          <label
                            key={i}
                            className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                              reviseSelectedAnswer === option
                                ? "border-primary bg-primary/5"
                                : "border-border hover:bg-muted/50"
                            }`}
                            data-testid={`label-revise-option-${i}`}
                          >
                            <RadioGroupItem value={option} />
                            <QuizText content={option} className="min-w-0 text-sm text-foreground" inControl />
                          </label>
                        ))}
                      </RadioGroup>
                    )}
                  </div>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmAiRevise}
              disabled={!reviseSelectedAnswer || (reviseDialogIndex !== null && questions[reviseDialogIndex]?.type === "selection" && !isValidSelectionQuestion({ ...questions[reviseDialogIndex], correctAnswer: reviseSelectedAnswer }))}
              data-testid="button-confirm-revise"
            >
              <Wrench className="h-4 w-4 mr-1" />
              {t('editQuiz.reviseWithAi')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}
