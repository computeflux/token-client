import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { type Language, languages } from "@/i18n";
import { GlobeIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

const shortLabels: Record<Language, string> = {
  en: "EN",
  zh: "中",
  ja: "日",
  ko: "한",
  ru: "Ру",
  de: "De",
};

export function LanguageMenu() {
  const { i18n } = useTranslation();
  const current = ((i18n.language || "en").split("-")[0] || "en") as Language;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 px-2 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
          aria-label="Language"
        >
          <GlobeIcon />
          <span className="text-xs font-medium">{shortLabels[current] ?? current}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(value) => {
            if (value) void i18n.changeLanguage(value);
          }}
        >
          {languages.map((lang) => (
            <DropdownMenuRadioItem key={lang.key} value={lang.key}>
              {lang.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
