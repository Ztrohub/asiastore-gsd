// Larger popup for the cashier: readable from a distance, and never taller than the screen.
export const posDialogClass = [
  "max-h-[calc(100dvh-1rem)] overflow-y-auto sm:max-w-lg 2xl:max-w-xl",
  "[&_[data-slot=dialog-title]]:text-xl 2xl:[&_[data-slot=dialog-title]]:text-2xl",
  "[&_[data-slot=dialog-description]]:text-lg 2xl:[&_[data-slot=dialog-description]]:text-xl",
  "[&_[data-slot=input]]:h-12 [&_[data-slot=input]]:text-xl 2xl:[&_[data-slot=input]]:text-2xl",
  "[&_[data-slot=dialog-footer]_[data-slot=button]]:h-11 [&_[data-slot=dialog-footer]_[data-slot=button]]:px-4",
  "[&_[data-slot=dialog-footer]_[data-slot=button]]:text-base 2xl:[&_[data-slot=dialog-footer]_[data-slot=button]]:text-lg",
].join(" ");
