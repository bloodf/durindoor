import { Suspense } from "react";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import ProviderLimits from "../usage/components/ProviderLimits";
import QuotaLoading from "./QuotaLoading";

export default function QuotaPage() {
  return (
    <div className="min-w-0 space-y-3">
      <PageHeader icon="speed" title="Quota Tracker" />
      <Suspense fallback={<QuotaLoading />}>
        <ProviderLimits />
      </Suspense>
    </div>
  );
}
