interface ThemeInput {
  colors: Record<string, string>;
  tokens: Record<string, string>;
}
export function resolveTheme(base: ThemeInput, delta?: Partial<ThemeInput>): Record<string, string>;
export function elementName(key: string): string | null;
export function variables(tokens: Record<string, string>): Record<string, string>;
