// Regras de categoria por palavra-chave na descrição (texto já normalizado: minúsculas, sem acentos).
// Usadas pela importação de CSV no app e pela integração com bancos no servidor, por isso este
// arquivo não pode depender do navegador.

export const RULES = [
  [/mercado ?livre|amazon|shopee|magalu|magazine|americanas|shein|aliexpress|renner|riachuelo|\bloja/, 'cat-compras'],
  [/mercado|supermerc|atacad|assai|carrefour|hortifrut|feira|pao de acucar|sacolao|\bextra\b/, 'cat-mercado'],
  [/ifood|rappi|restaurante|lanchonete|padaria|pizzaria|burger|mcdonald|\bcafe|starbucks|\bbar\b|sushi|churrasc/, 'cat-restaurantes'],
  [/uber|\b99\b|99 ?(app|pop|taxi)|taxi|combustivel|posto|shell|ipiranga|estacionamento|metro|onibus|pedagio|sem parar|bilhete unico/, 'cat-transporte'],
  [/netflix|spotify|youtube|disney|prime video|hbo|\bmax\b|globoplay|deezer|apple\.com|icloud|google one|paramount|crunchyroll/, 'cat-assinaturas'],
  [/aluguel|condominio|energia|\bluz\b|enel|cemig|copel|light|\bagua\b|sabesp|saneamento|internet|\bvivo\b|\bclaro\b|\btim\b|\boi\b|\bgas\b|iptu/, 'cat-moradia'],
  [/farmacia|drogaria|droga|raia|pacheco|hospital|clinica|consulta|laboratorio|exame|unimed|amil|odonto/, 'cat-saude'],
  [/curso|escola|faculdade|universidade|udemy|alura|livro|livraria|mensalidade escolar/, 'cat-educacao'],
  [/cinema|ingresso|sympla|show|teatro|steam|playstation|xbox|nintendo|viagem|hotel|airbnb|booking/, 'cat-lazer'],
  [/salario|pagamento de salario|folha de pagamento|proventos/, 'cat-salario'],
  [/rendimento|dividendo|juros|\bcdb\b|tesouro|resgate/, 'cat-investimentos'],
  [/pagamento de fatura|pagamento fatura|fatura do cartao|fatura cartao|cartao de credito/, 'cat-cartao'],
  [/aplicacao|aporte|investimento|corretora|\bcdb\b|tesouro|\blci\b|\blca\b|\bfii\b/, 'cat-investimentos-despesa'],
];

/** Primeira categoria cujas palavras aparecem no texto normalizado, ou null. */
export function ruleCategory(text) {
  for (const [re, id] of RULES) if (re.test(text)) return id;
  return null;
}
