export interface DictionaryItem {
  icon: string;
  title: string;
  category: string;
  summary: string;
  description: string;
}

export const DICTIONARY_ITEMS: DictionaryItem[] = [
  {
    icon: "🎖️",
    title: "Patente (Bronze, Prata, Ouro e Diamante)",
    category: "Carreira",
    summary: "Seu nível de maestria e evolução de vendas na empresa.",
    description:
      "Cada colaborador inicia em Bronze e vai conquistando novas patentes conforme vende mais no mês. Subir de patente libera bônus em dinheiro maiores, comissão progressiva extra e reconhecimento de liderança.",
  },
  {
    icon: "🏁",
    title: "Corrida do Mês (Pódio 1º, 2º e 3º)",
    category: "Competição",
    summary: "Disputa mensal saudável que reinicia todo dia 1º.",
    description:
      "No início de cada mês, o placar zera para que todos comecem em igualdade de condições. Isso garante que todo mundo tenha chance real de subir no pódio e conquistar os prêmios do mês.",
  },
  {
    icon: "💵",
    title: "Bônus Fixo em Dinheiro",
    category: "Recompensa",
    summary: "Valor financeiro pago diretamente ao atingir faixas de metas.",
    description:
      "Bateu a meta da patente dentro do mês? O bônus em dinheiro (ex: R$ 150 em Celulares ou R$ 100 em Acessórios) é somado à sua comissão, sem pegadinhas nem burocracia.",
  },
  {
    icon: "📈",
    title: "Comissão Progressiva Extra",
    category: "Comissão",
    summary: "Porcentagem adicional que turbina seus ganhos nas faixas mais altas.",
    description:
      "Ao alcançar a patente Ouro (+0,5%) ou Diamante (+1,0%), você ganha um acréscimo percentual sobre o faturamento de celulares, premiando quem entrega alta performance constante.",
  },
  {
    icon: "🔌",
    title: "Taxa de Anexo (Acessórios)",
    category: "Estratégia",
    summary: "Quantidade média de acessórios vendidos junto com cada aparelho ou atendimento.",
    description:
      "Mede o quanto você aproveita o momento da venda. Se o cliente comprou um celular e você ofereceu e vendeu película 3D + capinha antichoque + fonte turbo, você realizou uma taxa de 3.0x de anexo! O segredo é nunca deixar o cliente sair sem proteção para o aparelho novo.",
  },
  {
    icon: "🔄",
    title: "Trade-In (Aparelho na Troca)",
    category: "Negociação",
    summary: "Celular usado que o cliente entrega para abater no preço do novo.",
    description:
      "Aparelhos na troca são fundamentais para gerar estoque de seminovos com excelente margem. Cada troca captada ganha destaque com selo especial no ranking geral.",
  },
  {
    icon: "🎯",
    title: "Ticket Médio",
    category: "Eficiência",
    summary: "Valor financeiro médio gerado por atendimento.",
    description:
      "Calculado dividindo o faturamento total pelo número de vendas. Para subir o ticket médio, foque em aparelhos de maior valor agregado e combos de acessórios completos.",
  },
  {
    icon: "👥",
    title: "Regras de Participação (Celulares vs Acessórios)",
    category: "Regulamento",
    summary: "Divisão inteligente entre competição geral e crescimento da sua loja.",
    description:
      "O Ranking de Celulares é unificado entre todas as lojas e inclui também nossos técnicos. Já o Ranking de Acessórios é focado na meta local da sua unidade, permitindo que cada vendedora cresça junto com sua loja.",
  },
];
