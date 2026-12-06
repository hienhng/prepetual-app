import { Maximize2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useLanguage } from "@/lib/language-context";
import { cn } from "@/lib/utils";

export function getAttachmentPreviewUrl(...urls: (string | undefined)[]) {
  return urls.find(url => url && /^data:image\/(?:jpeg|png|gif|webp);base64,/i.test(url));
}

export function AttachmentImagePreview({ src, name, inline = false }: {
  src: string;
  name: string;
  inline?: boolean;
}) {
  const { t } = useLanguage();
  const label = t("fileUpload.viewImage", { name });

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button type="button" aria-label={label} title={label}
          className={cn("relative grid shrink-0 cursor-zoom-in place-items-center overflow-hidden rounded-lg bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            inline ? "max-w-full" : "size-10")}>
          <img src={src} alt="" decoding="async"
            className={inline ? "block max-h-60 max-w-full object-contain" : "size-full object-contain"} />
          <Maximize2 aria-hidden="true" className={cn("absolute rounded bg-black/65 text-white",
            inline ? "right-2 top-2 size-6 p-1" : "right-0.5 top-0.5 size-3.5 p-0.5")} />
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined}
        className="w-[calc(100vw-2rem)] max-w-5xl gap-3 rounded-2xl p-4 sm:p-6">
        <DialogTitle className="truncate pr-8 text-sm" title={name}>{name}</DialogTitle>
        <img src={src} alt={name} className="mx-auto block max-h-[75dvh] max-w-full rounded-lg object-contain" />
      </DialogContent>
    </Dialog>
  );
}
