import { ButtonHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
};

export function Button({ className, variant = "primary", ...props }: ButtonProps) {
  return (
    <button
      className={cn(
        "inline-flex min-h-12 items-center justify-center rounded-[18px] px-5 py-3 text-sm font-bold transition duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#d4ff3a] disabled:cursor-not-allowed disabled:opacity-55",
        variant === "primary" &&
          "border border-[#1a1a1a] bg-[#1a1a1a] text-[#d4ff3a] shadow-none hover:-translate-y-0.5 hover:bg-[#050505]",
        variant === "secondary" &&
          "border border-[#1a1a1a]/20 bg-[#f7f5ed] text-[#171717] shadow-none hover:-translate-y-0.5 hover:border-[#1a1a1a]/70 hover:bg-[#d4ff3a] hover:text-[#171717] active:bg-[#c8f42c]",
        variant === "ghost" && "border border-transparent text-[#2d2924] hover:bg-[#d4ff3a] hover:text-[#171717]",
        className
      )}
      {...props}
    />
  );
}
