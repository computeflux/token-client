import { type Language, languages } from "@/i18n";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";

const shortLabels: Record<Language, string> = {
  en: "EN",
  zh: "中",
  ja: "日",
  ko: "한",
  ru: "Ру",
  de: "De",
};

export function LanguageSwitcher({ className }: { className?: string }) {
  const { i18n } = useTranslation();
  const current = i18n.language as Language;

  return (
    <div
      className={cn(
        "inline-flex items-center rounded-lg border border-sidebar-border bg-sidebar-accent/50 p-0.5",
        className,
      )}
    >
      {languages.map((lang) => (
        <button
          key={lang.key}
          type="button"
          onClick={() => i18n.changeLanguage(lang.key)}
          className={cn(
            "px-2 py-1 text-[10px] font-medium rounded-md transition-colors",
            current === lang.key
              ? "bg-sidebar-primary text-sidebar-primary-foreground"
              : "text-sidebar-foreground/60 hover:text-sidebar-foreground",
          )}
        >
          {shortLabels[lang.key]}
        </button>
      ))}
    </div>
  );
}
