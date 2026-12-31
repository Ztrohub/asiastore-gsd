"use client";

import { useState, type ReactNode, type Ref } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type PickerOption = { key: string; label: ReactNode; onPick: () => void };

type Props = {
  id: string;
  label: string;
  placeholder: string;
  query: string;
  onQueryChange: (query: string) => void;
  options: PickerOption[];
  emptyText: string;
  inputRef?: Ref<HTMLInputElement>;
  onBlur?: () => void;
};

// Text box with a result list: arrows move, Enter picks, Escape closes.
export function SearchPicker(props: Props) {
  const { id, label, placeholder, query, onQueryChange, options, emptyText, inputRef, onBlur } = props;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const activeIndex = Math.min(active, options.length - 1);

  function pick(option: PickerOption | undefined) {
    if (!option) return;
    setOpen(false);
    setActive(0);
    option.onPick();
  }

  return (
    <div className="space-y-1">
      <label className="text-xs font-medium" htmlFor={id}>
        {label}
      </label>
      <div className="relative">
        <Input
          aria-activedescendant={open && options.length > 0 ? `${id}-${activeIndex}` : undefined}
          aria-controls={`${id}-list`}
          aria-expanded={open}
          autoComplete="off"
          id={id}
          onBlur={() => {
            setOpen(false);
            onBlur?.();
          }}
          onChange={(event) => {
            onQueryChange(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onClick={(event) => {
            // Typing replaces the current choice instead of adding to it.
            if (!open) event.currentTarget.select();
            setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (!open) {
                setOpen(true);
                return;
              }
              const next = activeIndex + (event.key === "ArrowDown" ? 1 : -1);
              setActive(Math.max(0, Math.min(options.length - 1, next)));
              document.getElementById(`${id}-${next}`)?.scrollIntoView({ block: "nearest" });
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (open) pick(options[activeIndex]);
              else setOpen(true);
            } else if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              setOpen(false);
            }
          }}
          placeholder={placeholder}
          ref={inputRef}
          role="combobox"
          value={query}
        />
        {open ? (
          <div
            className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-border bg-background shadow-sm"
            id={`${id}-list`}
            role="listbox"
          >
            {options.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">{emptyText}</p>
            ) : null}
            {options.map((option, index) => (
              <button
                aria-selected={index === activeIndex}
                className={cn(
                  "block w-full px-3 py-2 text-left text-sm hover:bg-muted",
                  index === activeIndex && "bg-primary/10",
                )}
                id={`${id}-${index}`}
                key={option.key}
                onClick={() => pick(option)}
                // Keeps focus in the text box, so the list is still there for the click.
                onMouseDown={(event) => event.preventDefault()}
                role="option"
                tabIndex={-1}
                type="button"
              >
                {option.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
