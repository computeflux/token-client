import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type Language, languages } from "@/i18n";
import { useTranslation } from "react-i18next";

const shortLabels: Record<Language, string> = {
  en: "EN",
  zh: "中",
  ja: "日",
  ko: "한",
  ru: "Ру",
  de: "De",
};

export function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const current = i18n.language as Language;

  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      spacing={1}
      value={current}
      onValueChange={(value) => {
        // 单选组不允许取消选中，忽略空值
        if (value) void i18n.changeLanguage(value);
      }}
      className="w-full"
      aria-label="Language"
    >
      {languages.map((lang) => (
        <ToggleGroupItem key={lang.key} value={lang.key} className="flex-1 px-1.5">
          {shortLabels[lang.key]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
