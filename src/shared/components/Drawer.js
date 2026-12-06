"use client";

/**
 * Legacy import path for the drawer.
 *
 * The one drawer implementation lives in the Durin DS component
 * (`@/shared/ui/components/Drawer.jsx`), which also understands the legacy
 * `isOpen` prop and the legacy `width` tokens ("sm"|"md"|"lg"|"xl"|"full",
 * defaulting to "md"). This module only re-exports it, so every existing
 * importer keeps working and a fix lands once instead of twice.
 */
export { default } from "@/shared/ui/components/Drawer.jsx";
