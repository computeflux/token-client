import { createContext, useContext, useEffect, useLayoutEffect, useState } from "react";

type Theme = "dark" | "light" | "system";

type ResolvedTheme = "dark" | "light";

export type Palette =
  | "default"
  | "aubergine"
  | "original"
  | "cobalt"
  | "eggplant"
  | "haze"
  | "monument"
  | "ochre"
  | "ollie"
  | "prussian"
  | "quartz"
  | "squid_ink"
  | "sunrise"
  | "tangerine"
  | "tawny"
  | "work_hard_play_hard";

const PALETTES: Palette[] = [
  "default",
  "aubergine",
  "original",
  "cobalt",
  "eggplant",
  "haze",
  "monument",
  "ochre",
  "ollie",
  "prussian",
  "quartz",
  "squid_ink",
  "sunrise",
  "tangerine",
  "tawny",
  "work_hard_play_hard",
];

type ThemeProviderProps = {
  children: React.ReactNode;
  defaultTheme?: Theme;
  defaultPalette?: Palette;
  storageKey?: string;
  paletteStorageKey?: string;
};

type ThemeProviderState = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: ResolvedTheme;
  palette: Palette;
  setPalette: (palette: Palette) => void;
};

const initialState: ThemeProviderState = {
  theme: "system",
  setTheme: () => null,
  resolvedTheme: "dark",
  palette: "aubergine",
  setPalette: () => null,
};

const ThemeProviderContext = createContext<ThemeProviderState>(initialState);

function systemPrefersDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function readStoredPalette(storageKey: string, fallback: Palette): Palette {
  const stored = localStorage.getItem(storageKey) as Palette | null;
  return stored && PALETTES.includes(stored) ? stored : fallback;
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  defaultPalette = "aubergine",
  storageKey = "mockwails-theme",
  paletteStorageKey = "token-client-palette",
  ...props
}: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem(storageKey) as Theme) || defaultTheme,
  );
  const [palette, setPaletteState] = useState<Palette>(() =>
    readStoredPalette(paletteStorageKey, defaultPalette),
  );
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() =>
    systemPrefersDark() ? "dark" : "light",
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemTheme(media.matches ? "dark" : "light");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const resolvedTheme: ResolvedTheme = theme === "system" ? systemTheme : theme;

  // Layout effect: the class must land before the first paint, otherwise the
  // app flashes the wrong palette on start.
  useLayoutEffect(() => {
    const root = window.document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(resolvedTheme);
  }, [resolvedTheme]);

  useLayoutEffect(() => {
    window.document.documentElement.dataset.palette = palette;
  }, [palette]);

  const value = {
    theme,
    resolvedTheme,
    setTheme: (next: Theme) => {
      localStorage.setItem(storageKey, next);
      setTheme(next);
    },
    palette,
    setPalette: (next: Palette) => {
      localStorage.setItem(paletteStorageKey, next);
      setPaletteState(next);
    },
  };

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  );
}

export const useTheme = () => {
  const context = useContext(ThemeProviderContext);

  if (context === undefined) throw new Error("useTheme must be used within a ThemeProvider");

  return context;
};
