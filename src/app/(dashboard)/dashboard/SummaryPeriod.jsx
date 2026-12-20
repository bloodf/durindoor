import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import Tabs from "@/shared/ui/components/Tabs.jsx";

const periods = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last7d", label: "7 days" },
  { value: "last30d", label: "30 days" },
  { value: "all", label: "All time" },
];

// Use the pane width so all five labels remain reachable beside an open sidebar.
export default function SummaryPeriod({ label, value, onChange, segmented = false, heading }) {
  const control = { "aria-label": label, value, onChange };
  return (
    <div className="@container min-w-0">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        {heading && <h2 className="text-sm font-semibold">{heading}</h2>}
        <div className="w-40 max-w-full @md:hidden">
          <Select {...control} options={periods} size="sm" />
        </div>
        <div className={segmented ? "hidden max-w-full @md:block" : "hidden w-full @md:block"}>
          {segmented
            ? <SegmentedControl {...control} options={periods} size="sm" />
            : <Tabs {...control} tabs={periods} />}
        </div>
      </div>
    </div>
  );
}
