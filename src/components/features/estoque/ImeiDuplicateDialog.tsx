import {
  AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { imeiStatusLabel, type ImeiOwner } from "@/lib/imeiLookup";

interface Props {
  /** IMEI repetido; null fecha o aviso */
  imei: string | null;
  /** aparelho que já tem o IMEI (null: existe, mas não foi possível ver qual) */
  owner: ImeiOwner | null;
  onClose: () => void;
}

/** Aviso de IMEI já cadastrado: mostra qual aparelho tem esse IMEI, em que loja e em que situação. */
export function ImeiDuplicateDialog({ imei, owner, onClose }: Props) {
  return (
    <AlertDialog open={imei !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>IMEI já cadastrado</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2 text-sm">
              <p>O IMEI <span className="font-mono font-semibold text-foreground">{imei}</span> já existe no sistema, então o aparelho não foi salvo.</p>
              {owner ? (
                <p>
                  Está cadastrado como <span className="font-semibold text-foreground">{owner.name}</span>
                  {owner.storeName ? <> na loja <span className="font-semibold text-foreground">{owner.storeName}</span></> : null}
                  {" "}({imeiStatusLabel(owner.status)}).
                </p>
              ) : (
                <p>Ele pertence a um aparelho que você não consegue ver daqui (provavelmente de outra loja).</p>
              )}
              <p>Confira o número digitado. Se for o mesmo aparelho, procure ele no estoque em vez de cadastrar de novo.</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={onClose}>Entendi</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
