import { useRef, type ComponentProps } from "react";
import CreateChatComposer from "@/components/create-chat-composer";
import PrepalEntrance from "@/components/prepal-entrance";
import PrepalGreetingMascot from "@/components/prepal-greeting-mascot";
import { useLanguage } from "@/lib/language-context";

type NewChatPromptProps = Omit<ComponentProps<typeof CreateChatComposer>, "placeholder" | "inputRef"> & {
  withMascotEntrance?: boolean;
};

export default function NewChatPrompt({ withMascotEntrance, ...props }: NewChatPromptProps) {
  const { t } = useLanguage();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mascot = <PrepalGreetingMascot inputRef={inputRef} />;

  return (
    <>
      <div className="mb-5 flex flex-col items-center gap-3 px-4 text-center sm:mb-6 sm:gap-4">
        {withMascotEntrance ? <PrepalEntrance>{mascot}</PrepalEntrance> : mascot}
        <h1 className="text-balance text-2xl font-semibold tracking-tight sm:text-3xl">{t("createChat.greeting")}</h1>
      </div>
      <CreateChatComposer {...props} inputRef={inputRef} placeholder={t("createChat.placeholder")} />
    </>
  );
}
