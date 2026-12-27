import { useToast } from "@/hooks/use-toast";
import { useLanguage } from "@/lib/language-context";
import { apiRequest } from "@/lib/queryClient";

export function useCopyQuizLink() {
  const { toast } = useToast();
  const { t } = useLanguage();

  return async (quizId: string) => {
    const id = encodeURIComponent(quizId);
    try {
      // Start the clipboard write while the browser still has the click's user activation.
      await navigator.clipboard.writeText(`${window.location.origin}/share/${id}`);
      await apiRequest("PUT", `/api/quiz/${id}/share`);
      toast({ title: t("history.linkCopied"), description: t("history.linkCopiedDesc") });
    } catch (error) {
      toast({
        title: t("history.failedShareLink"),
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    }
  };
}
