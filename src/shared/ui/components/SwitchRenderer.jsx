/** Shared switch DOM. Adapters retain class, event and ARIA precedence policies. */
export default function SwitchRenderer({ trackClassName, knobClassName, hideTrack, ...buttonProps }) {
  return (
    <button {...buttonProps}>
      <span aria-hidden={hideTrack ? true : undefined} className={trackClassName}>
        <span aria-hidden="true" className={knobClassName} />
      </span>
    </button>
  );
}
