import { type RefObject, useRef } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useModalEscape } from "../hooks/useModalEscape";
import { useTheme } from "../hooks/useTheme";
import { detailsOf, type LocationRow } from "./locations";
import { Facts, PAGE_PADDING, PageHead } from "./pageParts";

/**
 * A storage location's details, over Settings: whose Dropbox, where its notes
 * are at both ends and when they last synced, whole. For reading only, so an
 * open and a closed one alike; Back (and Escape) returns to Settings.
 */
export default function LocationDetails({
  row,
  onClose,
}: {
  row: LocationRow;
  onClose: () => void;
}) {
  const { BG, TEXT } = useTheme().theme;
  const pageRef = useRef<HTMLDivElement>(null);
  const title = "Location details";
  useFocusTrap(pageRef as RefObject<HTMLElement>, true, "container");
  useModalEscape(true, onClose);
  return (
    <div
      ref={pageRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      data-testid="location-details"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        padding: PAGE_PADDING,
        background: BG.standard,
        color: TEXT.primary,
        overflowY: "auto",
        outline: "none",
      }}
    >
      <PageHead title={title} onBack={onClose} />
      <Facts facts={detailsOf(row)} />
    </div>
  );
}
