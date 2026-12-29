import type { SpellingState } from "../../types/global";
import { useTheme } from "../../hooks/useTheme";
import { useSettings } from "../../context/SettingsContext";
import { SmallButton, Switch } from "./SettingsPrimitives";
import { Dropdown, SettingRow } from "./rows";

const names = new Intl.DisplayNames(["en-GB"], {
  type: "language",
  style: "short",
  languageDisplay: "standard",
});
/** A dictionary's name as a person says it: `en-GB` is English (UK). */
export const languageName = (code: string) => {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
};

/**
 * Settings' spelling rows: the switch, then the languages. Elsewhere the app
 * checks any number of languages together, chosen from a menu of ticks; on a
 * Mac the system chooses (Keyboard → Text Input), so the row says so and
 * opens that page rather than offering a control that would do nothing.
 * Every change applies at once.
 */
export default function SpellingRows() {
  const { theme } = useTheme();
  const { spelling: state, changeSpelling: change } = useSettings() as {
    spelling: SpellingState | null;
    changeSpelling: (next: { enabled?: boolean; languages?: string[] }) => Promise<void>;
  };
  if (!state) return null;

  const chosen = state.languages;
  // The ticked first, then the rest by name.
  const byName = (a: string, b: string) => languageName(a).localeCompare(languageName(b));
  const rows = [
    ...[...chosen].sort(byName),
    ...state.available.filter((l) => !chosen.includes(l)).sort(byName),
  ];

  return (
    <>
      <SettingRow label="Check spelling">
        <Switch
          checked={state.enabled}
          label="Check spelling"
          onChange={(enabled: boolean) => change({ enabled })}
        />
      </SettingRow>
      <SettingRow label="Languages">
        {state.setBySystem ? (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "4px 12px" }}>
            <span style={{ fontSize: 13, color: theme.TEXT.secondary }}>Set by your Mac</span>
            <SmallButton onClick={() => window.electronAPI?.openKeyboardSettings()}>
              Open Keyboard Settings
            </SmallButton>
          </div>
        ) : (
          <Dropdown
            label="Spelling languages"
            maxHeight={320}
            items={rows.map((code) => {
              const on = chosen.includes(code);
              return {
                label: languageName(code),
                role: "menuitemcheckbox" as const,
                checked: on,
                // One language is always checked; Check spelling is the off switch.
                disabled: on && chosen.length === 1,
                action: () =>
                  change({
                    languages: on ? chosen.filter((l) => l !== code) : [...chosen, code],
                  }),
              };
            })}
          >
            {chosen.map(languageName).join(", ")}
          </Dropdown>
        )}
      </SettingRow>
    </>
  );
}
