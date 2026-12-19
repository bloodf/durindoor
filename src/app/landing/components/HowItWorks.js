const STEPS = [
  ["Send a request", "Set the base URL and gateway key in your client. Choose a model ID, alias or combo."],
  ["Resolve the route", "DurinDoor selects a connection and translates between supported API formats."],
  ["Receive the response", "The selected provider runs the model. DurinDoor returns the result to your client."],
];

export default function HowItWorks() {
  return (
    <section className="scroll-mt-16 border-b border-dd-border py-6" id="how-it-works">
      <h2 className="mb-3 text-lg font-semibold">How it works</h2>
      <ol className="grid gap-4 md:grid-cols-3 md:gap-6">
        {STEPS.map(([title, description], index) => (
          <li key={title} className="flex gap-3">
            <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-dd-accent-soft text-sm font-semibold text-dd-accent">{index + 1}</span>
            <div>
              <h3 className="text-sm font-semibold leading-7">{title}</h3>
              <p className="text-[13px] leading-5 text-dd-muted">{description}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
