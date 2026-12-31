"use client";

import { useLayoutEffect, useRef, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

const MAX_DIGITS = 9;

export function parseRupiahInput(raw: string) {
  const digits = raw.replace(/\D/g, "").slice(0, MAX_DIGITS);
  return digits ? Number(digits) : null;
}

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  value: number | null;
  onValueChange: (value: number | null) => void;
};

// Whole rupiah with thousands separators. "50000", "50.000" and "50,000" all mean 50000.
export function RupiahInput({ value, onValueChange, ref: outerRef, ...props }: Props) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const digitsAfterCaret = useRef<number | null>(null);
  const text = value === null ? "" : value.toLocaleString("id-ID");

  // Adding a separator moves the caret to the end. Put it back at the same digit.
  useLayoutEffect(() => {
    const input = inputRef.current;
    const remaining = digitsAfterCaret.current;
    digitsAfterCaret.current = null;
    if (!input || remaining === null || document.activeElement !== input) return;
    let position = text.length;
    let seen = 0;
    while (position > 0 && seen < remaining) {
      position -= 1;
      if (/\d/.test(text[position])) seen += 1;
    }
    input.setSelectionRange(position, position);
  });

  return (
    <Input
      inputMode="numeric"
      {...props}
      onChange={(event) => {
        const raw = event.target.value;
        const caret = event.target.selectionStart ?? raw.length;
        digitsAfterCaret.current = raw.slice(caret).replace(/\D/g, "").length;
        onValueChange(parseRupiahInput(raw));
      }}
      ref={(node) => {
        inputRef.current = node;
        if (typeof outerRef === "function") outerRef(node);
        else if (outerRef) outerRef.current = node;
      }}
      value={text}
    />
  );
}
