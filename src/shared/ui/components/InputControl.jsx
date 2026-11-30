import { forwardRef } from "react";

/** Shared native control; adapters resolve API-specific precedence and Field state. */
const InputControl = forwardRef(function InputControl({ icon, iconPadding, inputProps, ...wrapperProps }, ref) {
  return (
    <div className="relative" {...wrapperProps}>
      {icon && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 flex items-center ${iconPadding}`}
        >
          <span className="material-symbols-outlined text-[18px] leading-none text-dd-subtle">
            {icon}
          </span>
        </span>
      )}
      <input ref={ref} {...inputProps} />
    </div>
  );
});

export default InputControl;
