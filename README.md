# Finance

Ferramenta de controle de gastos — inicialmente para uso pessoal, com planos de ser disponibilizada para outras pessoas no futuro.

## Estrutura

- [`alpha_0.1/`](alpha_0.1/) — primeiro esboço: web app com transações, categorias, resumo mensal, gráficos e importação de extrato CSV. Veja o README da pasta para rodar.
- [`alpha_0.2/`](alpha_0.2/) — tudo da 0.1 + categorias de despesa "Cartão de crédito" e "Investimentos" (aportes mensais) e criação de categoria direto do formulário de transação.
- [`alpha_0.4/`](alpha_0.4/) — tudo da 0.2 + **Metas** (orçamento com previsão de fechamento, projeção de 6 meses e objetivos de economia).
- [`alpha_0.5/`](alpha_0.5/) — tudo da 0.4 + **meta de investimentos mensais** (topo de Metas, aviso no formulário de transação e status no dashboard).
- [`alpha_0.6/`](alpha_0.6/) — tudo da 0.5 + **Assinaturas** (mini dashboard com logos dos serviços, peso na renda e status de cobrança).
- [`alpha_0.7/`](alpha_0.7/) — tudo da 0.6 + **Contas** (compras parceladas, recomendação de quanto ainda cabe no mês e card "A pagar" no dashboard).

- [`beta_0.8.1/`](beta_0.8.1/) — tudo da 0.7 rodando na **Cloudflare** (Workers + banco D1), com login via Cloudflare Access e sincronização entre computador e celular. Veja o README da pasta para publicar.
- [`beta_0.9.0/`](beta_0.9.0/) — versão atual: tudo da 0.8.1 + **integração com bancos** (Open Finance via Pluggy): transações chegam sozinhas, com categoria automática e uma lista "A revisar".

O histórico de mudanças está no [CHANGELOG](CHANGELOG.md).

## Roadmap

- [x] Receitas e despesas, categorias, resumo mensal, gráficos, importação CSV
- [x] Assinaturas
- [x] Metas: orçamento, projeção e objetivos
- [x] Meta de investimentos mensais
- [ ] Metas: simulador "e se?", sobra acumulada entre meses e alertas de limite
- [x] Contas (compras parceladas)
- [ ] Saldos por banco
- [x] Login e sincronização na nuvem (Cloudflare Access por enquanto)
- [x] **Integração com bancos** (Pluggy / Open Finance)
- [ ] Login próprio (Google) para abrir para outras pessoas
- [ ] Versões desktop e mobile
