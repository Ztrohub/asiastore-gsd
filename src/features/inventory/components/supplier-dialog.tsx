"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type { SupplierRecord } from "@/lib/offline/db";
import { saveSupplier } from "@/lib/offline/stock-receipts";

type Props = {
  supplier?: SupplierRecord;
  initialName?: string;
  onClose: () => void;
  onSaved: (supplier: SupplierRecord) => void;
};

// Mount it to open it.
export function SupplierDialog({ supplier, initialName = "", onClose, onSaved }: Props) {
  const [name, setName] = useState(supplier?.name ?? initialName);
  const [phone, setPhone] = useState(supplier?.phone ?? "");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    try {
      onSaved(await saveSupplier({ id: supplier?.id, name, phone }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Supplier gagal disimpan.");
    }
  }

  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{supplier ? "Ubah Supplier" : "Supplier Baru"}</DialogTitle>
          <DialogDescription>Nomor telepon boleh dikosongkan.</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={handleSubmit}>
          <label className="block space-y-1 text-sm">
            <span>Nama supplier</span>
            <Input autoFocus onChange={(event) => setName(event.target.value)} value={name} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Nomor telepon</span>
            <Input inputMode="tel" onChange={(event) => setPhone(event.target.value)} value={phone} />
          </label>
          {error ? <p className="text-sm text-destructive">{error}</p> : null}
          <DialogFooter>
            <Button onClick={onClose} type="button" variant="outline">
              Batal
            </Button>
            <Button type="submit">Simpan supplier</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
