import type { ComponentPropsWithoutRef } from "react";
import blink from "@/assets/images/Prepal-Blink.svg";
import thinking from "@/assets/images/Prepal-Thinking.svg";
import idle from "@/assets/images/Prepal-Waiting-Idle-Look-Around.svg";
import wink from "@/assets/images/Prepal-Wink.svg";
import { cn } from "@/lib/utils";

const prepalIcons = { blink, idle, thinking, wink };

type Props = Omit<ComponentPropsWithoutRef<"img">, "src"> & {
  size?: number;
  variant?: keyof typeof prepalIcons;
};

export default function AskPipIcon({ size = 24, variant = "idle", className, alt = "", ...props }: Props) {
  return (
    <img
      {...props}
      src={prepalIcons[variant]}
      width={size}
      height={size}
      className={cn("object-contain", className)}
      alt={alt}
    />
  );
}
