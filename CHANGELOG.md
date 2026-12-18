# Changelog

Todas as mudanças relevantes do projeto ficam registradas aqui.
Cada versão tem sua própria pasta no repositório (ex.: `alpha_0.2/`).

## [beta 0.9.0] — 2026-12-18

**Integração com bancos** (Open Finance via Pluggy), a função principal do projeto daqui para frente.

### Adicionado
- Tela **Bancos** no menu:
  - **Conectar banco** abre o widget oficial da Pluggy (banco direto ou Meu Pluggy), com a data a partir da qual importar.
  - Lista **A revisar**: cada transação que chegou mostra a categoria sugerida; você troca se quiser e dá OK, ou usa "Confirmar todas".
  - **Possível repetida**: quando uma transação do banco bate com uma lançada à mão (mesmo valor, até 2 dias de diferença), o app pergunta qual fica.
  - Conexões com logo do banco, contas e cartões, situação (Atualizado, Atualizando, Precisa reconectar), resultado da última busca e os botões Atualizar, Reconectar e Desconectar.
- **Categoria automática** no servidor: o que você já confirmou para a mesma descrição, assinaturas conhecidas, as regras da importação CSV, compras parceladas no cartão (Parcelas) e a categoria da Pluggy.
- **Sem contar duas vezes**: pagamento de fatura (com o cartão também conectado) e transferências entre contas suas são ignorados; transações pendentes esperam até serem lançadas.
- Transações chegam por **webhook** da Pluggy (quase na hora), por uma **rotina a cada 4 horas** e pelo botão **Atualizar**. Se o banco remover uma transação que você ainda não revisou, ela some do app.
- Aviso na **Visão geral** e número no menu quando há transações para revisar; etiquetas "banco" e "revisar" na lista de transações; o formulário mostra a conta e o texto original do extrato.

### Alterado
- As regras de categoria por palavra-chave saíram do importador CSV para um módulo compartilhado com o servidor.
- `preview_urls` desligado no Worker: só o endereço principal, protegido pelo Access, fica no ar.

### Segurança
- Credenciais da Pluggy só como segredos do Worker. O navegador recebe apenas um token de uso restrito para o widget.
- O webhook é o único caminho sem login e exige a chave secreta na URL ou a assinatura da Pluggy; mesmo assim, o servidor sempre busca os dados de novo na Pluggy em vez de confiar no aviso.
- Uma conexão criada por outro e-mail não pode ser ligada à sua conta.

## [beta 0.8.1] — 2026-12-17

Primeira versão **beta**: o Finance sai do `localhost` e vai para a nuvem (Cloudflare).

### Adicionado
- **Servidor na Cloudflare** (`beta_0.8.1/`): um Worker serve o site e uma API (`/api/me`, `/api/sync`), com os dados no banco **D1**.
- **Login com Cloudflare Access**: só e-mails liberados entram. O servidor confere a assinatura do token do Access em toda chamada.
- **Sincronização** entre computador e celular:
  - ao abrir, ao voltar para a aba, ao reconectar e a cada 60 s o app busca novidades; mudanças locais são enviadas em ~1 s;
  - só o que mudou é enviado (cada transação é uma linha no banco);
  - funciona **sem internet**: continua salvando no navegador e envia quando a conexão volta;
  - no primeiro acesso, se a nuvem já tem dados eles são baixados; se está vazia, os dados do navegador sobem.
- Rodapé do menu e card **Conta** em Ajustes mostram o e-mail, a situação (Sincronizado, Sincronizando, Sem internet…), "Sincronizar agora" e "Sair".
- Tabela de transações pronta para receber lançamentos criados pelo servidor — a base da futura **integração com bancos**.

### Alterado
- Versão exibida passa a ser "beta 0.8.1"; em Ajustes, "Sobre" lista a integração com bancos como próximo passo.

## [alpha 0.7] — 2026-12-16

Nova tela **Contas** (compras parceladas).

### Adicionado
- **Contas**: cadastre um item com nome, **categoria livre** (digite qualquer nome; ela fica salva como sugestão), valor total,
  número de parcelas, mês da primeira parcela e dia do vencimento.
  - Mini dashboard por mês: total de parcelas do mês, quanto isso representa **da renda** e **dos gastos do mês**,
    e **quanto ainda dá para assumir por mês** em novas parcelas.
  - **Recomendação**: o menor valor entre (a) o que falta para chegar a 30% da renda comprometida com parcelas e
    (b) o que sobra depois dos gastos e investimentos de costume (média dos últimos 3 meses) e das parcelas atuais.
  - Lista das contas com parcela atual (ex.: 4/10), vencimento, progresso, quanto falta e quando termina.
  - Botão **Pagar**: registra a parcela como despesa na nova categoria **Parcelas** (clicar em "Paga" desfaz).
  - Gráfico do compromisso nos próximos 12 meses ("sem parcelas a partir de…") e total por categoria.
  - No formulário, um aviso mostra o valor da parcela e se ela cabe na recomendação.
- **Visão geral**: card **"A pagar no mês"**, juntando as parcelas das contas e as assinaturas ativas, com total,
  quanto falta pagar e botões para pagar/registrar.
- Dados de exemplo com duas contas (Celular novo 10x e Geladeira 12x).

### Alterado
- "Contas" saiu do "Em breve" e virou item do menu (o "Em breve" ficou vazio e some).
- Migração automática dos dados para a versão 5 (contas e categoria Parcelas), sem perder nada da 0.6.

## [alpha 0.6] — 2026-12-16

Nova tela **Assinaturas**.

### Adicionado
- **Assinaturas** no menu, com um mini dashboard por mês:
  - gasto do mês com assinaturas (e comparação com o mês anterior), quanto isso representa **da renda** e **das despesas** do mês,
    número de assinaturas ativas e custo estimado por mês e por ano;
  - lista dos serviços com **logo**, data e valor da última cobrança e status (*Cobrada*, *Ainda não cobrada*, *Não cobrada*, *Sem cobrança recente*);
  - gráfico dos últimos 6 meses e lista das cobranças do mês;
  - atalhos para registrar a cobrança dos serviços mais comuns.
- O serviço é **reconhecido pela descrição** da transação na categoria Assinaturas (Netflix, Spotify, Amazon Prime, HBO Max, Disney+,
  YouTube Premium, Globoplay, Apple Music, Paramount+, ChatGPT e outros). Logos do [Simple Icons](https://simpleicons.org) (CC0);
  serviços sem logo lá (Amazon Prime, Disney+, Globoplay, ChatGPT, Microsoft 365, Canva, Adobe…) usam um selo com a cor e a sigla da marca.
- **Formulário de transação**: na categoria Assinaturas aparece um campo discreto com o serviço reconhecido, o total de assinaturas
  do mês e quanto ele representa da renda com o valor digitado.
- Transações de assinatura mostram o logo do serviço nas listas.
- Dados de exemplo com Amazon Prime, HBO Max (assinada há pouco) e Disney+ (cancelada).

### Alterado
- No celular, a barra de navegação inferior rola na horizontal (são 7 itens) e mantém o item ativo visível.

## [alpha 0.5] — 2026-12-16

**Meta de investimentos mensais.**

### Adicionado
- **Meta de investimentos mensais** no topo da tela Metas (visível em todas as abas): você define quanto quer investir por mês e vê
  quanto já investiu no mês, a porcentagem da meta, o status (*Em andamento*, *Atingida* ou *Não atingida* em meses passados),
  quanto falta, o **total já guardado** em aportes, os rendimentos do mês e um histórico dos últimos 6 meses. Tem botão "Registrar aporte".
- **Resumo no formulário de transação**: ao escolher uma categoria de investimento (despesa), aparece um campo discreto com quanto
  já foi investido no mês da data, a meta e como fica com o valor digitado (ex.: "faltam R$ 1.200,00" ou "bate a meta").
- **Visão geral**: o card de saldo mostra o status da meta de investimentos e do orçamento do mês (com atalho para Metas),
  e a lista de categorias de despesa mostra o limite de cada uma, colorido pelo status.
- Categorias podem ser marcadas como **"Conta como investimento"** (despesa = aporte, receita = rendimento). As duas categorias
  "Investimentos" já vêm marcadas, e a tela Categorias mostra um selo "investimento".

### Alterado
- Categorias de investimento saíram dos **limites de gasto** (lista, sugestão de limites e teto mensal): aporte segue a meta de investimentos.
- Na **Projeção**, o cenário "se cumprir as metas" usa a meta de investimentos (ou a média de aportes, se não houver meta).
- "Registrar aporte" dos objetivos funciona com qualquer categoria de despesa marcada como investimento.
- Dados de exemplo incluem meta de investimentos de R$ 1.500,00.
- Migração automática dos dados para a versão 4, sem perder nada da 0.4.

## [alpha 0.4] — 2026-11-12

Nova tela **Metas**. (Não houve versão 0.3.)

### Adicionado
- **Orçamento**: limite mensal por categoria de despesa e teto opcional para o mês inteiro.
  - Status por categoria: *Dentro*, *Atenção* (a partir de 80% do limite ou quando a previsão passa do limite) e *Estourou*.
  - **Previsão de fechamento do mês**: no começo do mês pesa mais a média dos meses anteriores; conforme o mês avança, pesa mais o ritmo atual.
  - Barra de progresso com marcador de "hoje", valor disponível e quanto ainda dá para gastar por dia.
  - Categorias podem ser marcadas como **gasto fixo** (previstas pela média, não pelo ritmo). Moradia, Educação, Assinaturas, Cartão de crédito e Investimentos já vêm marcadas.
  - **Sugestão automática de limites** pela média dos últimos 3 meses (arredondada para cima em múltiplos de R$ 50).
  - Navegação por mês: meses passados mostram o resultado; meses futuros, limites e médias.
- **Projeção**: renda mensal fixa informada pelo usuário e sobra acumulada do mês atual + 6 meses, em dois cenários
  (*se cumprir as metas* e *se continuar como está*), com gráfico de linhas e tabela mês a mês.
- **Objetivos de economia**: nome, valor, prazo, valor já guardado, cor e ícone.
  - Mostra quanto falta, o necessário por mês até o prazo, o ritmo atual de aportes e a data prevista para chegar lá (dentro ou fora do prazo).
  - Aportes são transações na categoria Investimentos (despesa) destinadas a um objetivo. O formulário de transação ganhou o campo "Destinar a um objetivo", e o botão "Registrar aporte" já preenche tudo.
  - Transações destinadas a um objetivo mostram o nome dele na lista.
- Dados de exemplo agora incluem renda mensal, limites e dois objetivos com aportes.

### Alterado
- "Metas" saiu do "Em breve" e virou item do menu.
- Migração automática dos dados para a versão 3 (orçamentos, objetivos, renda e marcação de gasto fixo), sem perder nada da 0.2.

### Corrigido
- Elementos com o atributo `hidden` agora ficam sempre ocultos, mesmo quando o CSS define outro `display`.

## [alpha 0.2] — 2026-11-10

### Adicionado
- **Criar categoria direto do formulário de transação**: o seletor de categorias ganhou o botão
  "+ Nova categoria". Ele abre o cadastro de categoria já no tipo certo (despesa ou receita) e,
  ao salvar, a categoria nova já fica selecionada na transação.

## [alpha 0.2] — 2026-11-09

### Adicionado
- Nova categoria de despesa **Cartão de crédito** (com ícone de cartão, também disponível no seletor de ícones).
- Nova categoria de despesa **Investimentos**, para registrar os aportes mensais. A categoria
  "Investimentos" de receita continua existindo para rendimentos.
- A importação de CSV sugere as novas categorias (ex.: "Pagamento de fatura", "Aplicação CDB").

### Alterado
- Migração automática dos dados da alpha 0.1: as duas categorias novas são adicionadas uma única vez,
  sem mexer nos dados existentes.

## [alpha 0.1] — 2026-11-06

### Adicionado
- Primeiro esboço do web app (HTML, CSS e JavaScript puros, sem dependências).
- Visão geral: saldo do mês, receitas x despesas, comparação com o mês anterior, taxa de economia,
  gráfico dos últimos 6 meses e rosca por categoria.
- Transações: criar, editar, excluir, buscar, filtrar e exportar em CSV.
- Categorias padrão e personalizadas (nome, cor e ícone).
- Importação de extrato CSV com detecção de colunas, categorização automática e aviso de duplicadas.
- Ajustes: backup/restauração em JSON, dados de exemplo e apagar tudo.
- Layout horizontal no desktop e navegação inferior no celular.
