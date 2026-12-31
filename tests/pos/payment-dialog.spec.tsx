import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PosPaymentDialog } from "@/features/pos/components/pos-payment-dialog";

function setup() {
  const onSubmit = vi.fn();
  render(
    <PosPaymentDialog
      lines={[{ id_produk: "p", nama_produk: "A", unit_price: 37_500, qty: 1 }]}
      onClose={() => undefined}
      onSubmit={onSubmit}
      open
      orderDiscount={0}
      paymentMethod="cash"
    />,
  );
  return { onSubmit, user: userEvent.setup(), input: screen.getByLabelText("Uang diterima") };
}

describe("cash payment dialog", () => {
  it.each(["50000", "50.000", "50,000"])("reads %s as 50000 and confirms with Enter", async (typed) => {
    const { onSubmit, user, input } = setup();
    await user.clear(input);
    await user.type(input, `${typed}{Enter}`);
    expect(input).toHaveValue("50.000");
    expect(onSubmit).toHaveBeenCalledWith({ amountReceived: 50_000 });
  });

  it("accepts Enter right away as exact payment", async () => {
    const { onSubmit, user } = setup();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith({ amountReceived: 37_500 });
  });

  it("fills a banknote, keeps focus in the field and hides notes that are too small", async () => {
    const { onSubmit, user, input } = setup();
    expect(screen.queryByRole("button", { name: /20\.000/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /100\.000/ }));
    expect(input).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith({ amountReceived: 100_000 });
  });

  it("keeps the caret in place when editing the middle of the number", async () => {
    const { user, input } = setup();
    (input as HTMLInputElement).setSelectionRange(1, 1);
    await user.keyboard("1");
    expect(input).toHaveValue("317.500");
    expect((input as HTMLInputElement).selectionStart).toBe(2);
  });
});
