import { type Palette, useTheme } from "@/components/theme-provider";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { MonitorIcon, MoonIcon, SunIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

const PALETTE_OPTIONS: { value: Palette; labelKey: string; swatch: string }[] = [
  { value: "default", labelKey: "theme.paletteDefault", swatch: "#737373" },
  { value: "aubergine", labelKey: "theme.paletteAubergine", swatch: "#4a154b" },
  { value: "original", labelKey: "theme.paletteOriginal", swatch: "#3f0e40" },
  { value: "cobalt", labelKey: "theme.paletteCobalt", swatch: "#1f3a93" },
  { value: "eggplant", labelKey: "theme.paletteEggplant", swatch: "#2d1b4e" },
  { value: "haze", labelKey: "theme.paletteHaze", swatch: "#f4f1f7" },
  { value: "monument", labelKey: "theme.paletteMonument", swatch: "#1d1c1d" },
  { value: "ochre", labelKey: "theme.paletteOchre", swatch: "#8a5a00" },
  { value: "ollie", labelKey: "theme.paletteOllie", swatch: "#1f6f78" },
  { value: "prussian", labelKey: "theme.palettePrussian", swatch: "#0b2a4a" },
  { value: "quartz", labelKey: "theme.paletteQuartz", swatch: "#efe7f5" },
  { value: "squid_ink", labelKey: "theme.paletteSquidInk", swatch: "#0f1b2d" },
  { value: "sunrise", labelKey: "theme.paletteSunrise", swatch: "#c2412d" },
  { value: "tangerine", labelKey: "theme.paletteTangerine", swatch: "#d9620a" },
  { value: "tawny", labelKey: "theme.paletteTawny", swatch: "#7a4a1e" },
  { value: "work_hard_play_hard", labelKey: "theme.paletteWorkHardPlayHard", swatch: "#1f6f5c" },
];

export function ThemeMenu() {
  const { t } = useTranslation();
  const { theme, setTheme, resolvedTheme, palette, setPalette } = useTheme();
  const currentPalette =
    PALETTE_OPTIONS.find((option) => option.value === palette) ?? PALETTE_OPTIONS[1];

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="hover:bg-sidebar-accent hover:text-sidebar-accent-foreground dark:hover:bg-sidebar-accent"
          aria-label={t("theme.toggle")}
          title={t("theme.toggle")}
        >
          {resolvedTheme === "dark" ? <MoonIcon /> : <SunIcon />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuRadioGroup
          value={theme}
          onValueChange={(value) => setTheme(value as "light" | "dark" | "system")}
        >
          <DropdownMenuRadioItem value="light">
            <SunIcon />
            {t("theme.light")}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">
            <MoonIcon />
            {t("theme.dark")}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="system">
            <MonitorIcon />
            {t("theme.system")}
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <span
              className="size-3 rounded-full ring-1 ring-foreground/20"
              style={{ backgroundColor: currentPalette.swatch }}
            />
            <span className="truncate">
              {t("theme.palette")}: {t(currentPalette.labelKey)}
            </span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-80 w-56 overflow-y-auto">
            <DropdownMenuRadioGroup
              value={palette}
              onValueChange={(value) => setPalette(value as Palette)}
            >
              {PALETTE_OPTIONS.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={option.value}>
                  <span
                    className="size-3 rounded-full ring-1 ring-foreground/20"
                    style={{ backgroundColor: option.swatch }}
                  />
                  {t(option.labelKey)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
