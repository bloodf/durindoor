/** Use the same base-path-aware gateway mark throughout sign-in. */
export function LoginBrand() {
  return (
    <div className="flex items-center gap-2 text-lg font-semibold tracking-tight text-dd-text">
      <span
        aria-hidden="true"
        className="size-8 bg-contain bg-no-repeat"
        style={{ backgroundImage: `url("${process.env.NEXT_PUBLIC_BASE_PATH || ""}/favicon.svg")` }}
      />
      DurinDoor
    </div>
  );
}
