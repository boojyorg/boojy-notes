import type { ReactNode } from "react";
import { version as appVersion } from "../../../package.json";
import { useTheme } from "../../hooks/useTheme";
import { isPhone } from "../../utils/platform";
import { fromTouch } from "../../utils/touch";
import { Lockup } from "../Wordmark";
import { SettingsRule } from "./SettingsPrimitives";
import { ROW_FONT } from "./rows";

/** A quiet footer link: muted like the line, underlined on hover. */
function FooterLink({ href, children }: { href: string; children: string }) {
  const { theme } = useTheme();
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      style={{ color: theme.TEXT.muted, textDecoration: "none" }}
      onMouseEnter={(event) => {
        if (fromTouch(event)) return;
        event.currentTarget.style.textDecoration = "underline";
      }}
      onMouseLeave={(event) => (event.currentTarget.style.textDecoration = "none")}
    >
      {children}
    </a>
  );
}

/**
 * Settings' foot: the app's name, who makes it and its version, then the
 * product page and the privacy policy. `children` stand at its right (the
 * desktop's Updates). It keeps to the bottom while there is room, and scrolls
 * with the rest when there is not.
 */
export default function SettingsFooter({ children }: { children?: ReactNode }) {
  const { TEXT } = useTheme().theme;
  return (
    <div style={{ marginTop: "auto", flexShrink: 0 }}>
      <SettingsRule />
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px 16px",
          paddingTop: 4,
          fontSize: isPhone ? 13 : 12,
          lineHeight: 1.6,
          color: TEXT.muted,
        }}
      >
        {/* The phone's measures itself, so a line with no room for Privacy drops
            its dot with it (`settingsStyles`). */}
        <div style={isPhone ? { flex: "1 1 100%", containerType: "inline-size" } : { minWidth: 0 }}>
          <div style={{ marginBottom: 6 }}>
            <Lockup width={132} />
          </div>
          <div>Made by Tyr · v{appVersion}</div>
          <div>
            <FooterLink href="https://boojy.org/notes/">boojy.org/notes</FooterLink>{" "}
            <span className="settings-foot-next">
              <span className="settings-foot-dot">· </span>
              <FooterLink href="https://boojy.org/privacy/">Privacy</FooterLink>
            </span>
          </div>
        </div>
        {children && <div style={{ fontSize: ROW_FONT }}>{children}</div>}
      </div>
    </div>
  );
}
