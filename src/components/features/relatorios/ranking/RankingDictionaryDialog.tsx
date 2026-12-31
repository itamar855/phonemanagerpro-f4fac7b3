import React from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { BookOpen } from "lucide-react";
import { DICTIONARY_ITEMS } from "./rankingDictionary";

// Janela "Mini Dicionário de Metas e Gamificação".
interface RankingDictionaryDialogProps {
  dictOpen: boolean;
  setDictOpen: (open: boolean) => void;
}

export const RankingDictionaryDialog: React.FC<RankingDictionaryDialogProps> = ({ dictOpen, setDictOpen }) => (
  <Dialog open={dictOpen} onOpenChange={setDictOpen}>
    <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle className="text-base font-display flex items-center gap-2">
          <BookOpen className="h-5 w-5 text-primary" />
          Mini Dicionário de Metas & Gamificação
        </DialogTitle>
        <DialogDescription className="text-xs text-muted-foreground">
          Entenda cada conceito, como conquistar as patentes e como multiplicar seus ganhos.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3 py-2">
        {DICTIONARY_ITEMS.map((item, idx) => (
          <div
            key={idx}
            className="p-3.5 rounded-xl border border-border/60 bg-muted/20 space-y-1.5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xl">{item.icon}</span>
                <span className="font-bold text-sm text-foreground">{item.title}</span>
              </div>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 font-semibold uppercase">
                {item.category}
              </span>
            </div>
            <p className="text-xs font-semibold text-primary pl-7">{item.summary}</p>
            <p className="text-xs text-muted-foreground leading-relaxed pl-7">
              {item.description}
            </p>
          </div>
        ))}
      </div>
    </DialogContent>
  </Dialog>
);
