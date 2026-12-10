import "@/shared/ui/v5/production/v5-tokens.css";
import { DashboardLayout } from "@/shared/components";
import MockNetwork from "@site/components/demo/MockNetwork.jsx";
import DemoBanner from "@site/components/demo/DemoBanner.jsx";
import DemoAuthGuard from "@site/components/demo/DemoAuthGuard.jsx";
import UiV5Root from "./UiV5Root.jsx";

export const metadata = { title: "DurinDoor demo dashboard", robots: { index: false, follow: false } };

// V5 styling is unconditional on dashboard demo routes.
const SET_ATTRIBUTE = `document.documentElement.setAttribute("data-ui","v5")`;

export default function Layout({ children }) {
  return (
    <>
      {/* Pre-paint attribute for the first server render; UiV5Root keeps it in sync on client navigation. */}
      <script dangerouslySetInnerHTML={{ __html: SET_ATTRIBUTE }} />
      <UiV5Root />
      <MockNetwork />
      <DemoAuthGuard>
        <DashboardLayout>{children}</DashboardLayout>
        <DemoBanner />
      </DemoAuthGuard>
    </>
  );
}
