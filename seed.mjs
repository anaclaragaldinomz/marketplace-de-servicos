// Cadastra prestadores de EXEMPLO (fictícios) para demonstrar o sistema,
// por exemplo para mostrar para a professora sem precisar cadastrar na mão.
//
// Como usar: com o servidor rodando (node server.js), em outro terminal:
//   node seed.mjs        (ou: npm run seed)
//
// Os exemplos são genéricos e podem ser editados ou excluídos na aba
// "Sou prestador". Rodar de novo cadastra os exemplos outra vez.

const BASE = process.env.BASE_URL || "http://localhost:3000";

const examples = [
  { name: "Exemplo: Maria Faxina", category: "Limpeza", specialty: "Faxina residencial",
    description: "Prestadora fictícia de demonstração.", priceCents: 8000, priceUnit: "hora",
    city: "São Paulo", neighborhood: "Centro", state: "SP", phone: "", available: true },
  { name: "Exemplo: João Eletricista", category: "Eletricista", specialty: "Instalações e reparos elétricos",
    description: "Prestador fictício de demonstração.", priceCents: 15000, priceUnit: "servico",
    city: "São Paulo", neighborhood: "Zona Sul", state: "SP", phone: "", available: true },
  { name: "Exemplo: Ana Aulas", category: "Aulas particulares", specialty: "Matemática para ensino médio",
    description: "Prestadora fictícia de demonstração.", priceCents: 6000, priceUnit: "hora",
    city: "Campinas", neighborhood: "Centro", state: "SP", phone: "", available: true },
  { name: "Exemplo: Carlos Pintura", category: "Pintura", specialty: "Pintura de apartamentos",
    description: "Prestador fictício de demonstração.", priceCents: 35000, priceUnit: "diaria",
    city: "Campinas", neighborhood: "Taquaral", state: "SP", phone: "", available: false },
];

for (const example of examples) {
  const res = await fetch(`${BASE}/api/providers`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(example),
  });
  if (!res.ok) {
    console.error("Falhou:", example.name, await res.text());
    process.exit(1);
  }
  console.log("Cadastrado:", example.name);
}
console.log("Pronto! Recarregue a página do marketplace.");
