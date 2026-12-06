import { Copy, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";
import { useLanguage } from "@/lib/language-context";

export function ChatResponseActions({ content, busy, regenerating, onRegenerate }: {
  content: string;
  busy: boolean;
  regenerating: boolean;
  onRegenerate: () => void;
}) {
  const { t } = useLanguage();

  async function copyResponse() {
    try {
      await navigator.clipboard.writeText(content);
      toast({ title: t("chatbot.responseCopied") });
    } catch {
      toast({ title: t("chatbot.copyFailed"), variant: "destructive" });
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button type="button" size="sm" variant="ghost" className="px-2 text-xs text-muted-foreground" onClick={copyResponse}>
        <Copy aria-hidden="true" />
      </Button>
      <Button type="button" size="sm" variant="ghost" className="px-2 text-xs text-muted-foreground" disabled={busy} onClick={onRegenerate}>
        {regenerating ? <Loader2 className="motion-safe:animate-spin" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
        {t(regenerating ? "chatbot.regenerating" : "")}
      </Button>
      <span role="status" className="sr-only">{regenerating ? t("chatbot.regenerating") : ""}</span>
    </div>
  );
}
